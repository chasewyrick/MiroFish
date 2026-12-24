"""Live-web research + AI prediction engine ("Ask & Predict").

Pipeline:
1. Search the live web (DuckDuckGo via ``ddgs``, an open-source package) for
   recent news / pages about the user's question.
2. Fetch the top articles and extract their readable text with ``trafilatura``
   (also open source).
3. Ask the configured LLM (Ollama, OpenAI, or any OpenAI-compatible API) for a
   structured, calibrated forecast as strict JSON grounded in those sources.
4. Store the result as JSON under ``<data>/predictions/`` and return it.
"""

from __future__ import annotations

import json
import os
import re
import time
import urllib.parse
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Any, Dict, List

from .. import paths
from ..config import Config
from ..utils.llm_client import LLMClient
from ..utils.logger import get_logger

logger = get_logger('mirofish.live')

# Stored next to the other writable data (honours MIROFISH_DATA_DIR)
PREDICTIONS_DIR = os.path.join(paths.DATA_ROOT, 'predictions')

USER_AGENT = (
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
    '(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
)

MAX_ARTICLE_CHARS = 3500
MAX_SOURCE_CHARS_IN_PROMPT = 5600


# ---------------------------------------------------------------------------
# 1. Live web search
# ---------------------------------------------------------------------------

def _normalise_item(item: Dict[str, Any]) -> Dict[str, Any]:
    url = (item.get('url') or item.get('href') or '').strip()
    title = (item.get('title') or '').strip()
    source = (item.get('source') or urllib.parse.urlparse(url).netloc or '').strip()
    date = (item.get('date') or item.get('published') or item.get('publishedDate') or '')
    if isinstance(date, (int, float)):
        try:
            date = datetime.fromtimestamp(date, tz=timezone.utc).strftime('%Y-%m-%d %H:%M UTC')
        except Exception:
            date = ''
    snippet = (item.get('body') or item.get('excerpt') or item.get('description') or '').strip()
    return {
        'title': title,
        'url': url,
        'source': source,
        'date': str(date).strip(),
        'snippet': re.sub(r'\s+', ' ', snippet)[:600],
    }


def search_live(question: str, max_results: int = 5) -> List[Dict[str, Any]]:
    """Search the live web for recent coverage related to the question."""
    try:
        from ddgs import DDGS
    except Exception as exc:  # pragma: no cover - dependency missing
        logger.warning(f"ddgs is not installed, live search skipped: {exc}")
        return []

    query = ' '.join(question.split())[:300]
    raw: List[Dict[str, Any]] = []

    try:
        with DDGS() as ddgs:
            try:
                raw.extend(list(ddgs.news(query, max_results=max_results + 4, timelimit='w') or []))
            except Exception as exc:
                logger.warning(f"ddgs.news failed: {exc}")
            if len(raw) < 2:
                try:
                    raw.extend(list(ddgs.text(query, max_results=max_results + 4) or []))
                except Exception as exc:
                    logger.warning(f"ddgs.text failed: {exc}")
    except Exception as exc:
        logger.warning(f"Live search failed: {exc}")

    items: List[Dict[str, Any]] = []
    seen_urls = set()
    seen_titles = set()
    for entry in raw:
        if not isinstance(entry, dict):
            continue
        item = _normalise_item(entry)
        if not item['url'] or not item['title']:
            continue
        key_url = item['url'].split('#')[0].rstrip('/')
        key_title = re.sub(r'\W+', '', item['title'].lower())[:80]
        if key_url in seen_urls or (key_title and key_title in seen_titles):
            continue
        seen_urls.add(key_url)
        seen_titles.add(key_title)
        items.append(item)
        if len(items) >= max_results + 3:
            break
    return items


# ---------------------------------------------------------------------------
# 2. Article fetching / readable-text extraction
# ---------------------------------------------------------------------------

def fetch_article_text(url: str, timeout: int = 12, max_chars: int = MAX_ARTICLE_CHARS) -> str:
    """Download a web page and extract its main text (open-source trafilatura)."""
    try:
        req = urllib.request.Request(
            url,
            headers={
                'User-Agent': USER_AGENT,
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.9',
            },
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            ctype = (resp.headers.get('Content-Type') or '').lower()
            if ctype and 'html' not in ctype and 'text' not in ctype and 'xml' not in ctype:
                return ''
            raw = resp.read(2_500_000)
        html = raw.decode('utf-8', 'ignore')
        try:
            import trafilatura
            text = trafilatura.extract(
                html, url=url, include_comments=False, include_tables=False, favor_precision=True
            )
        except Exception as exc:
            logger.info(f"trafilatura failed for {url}: {exc}")
            text = re.sub(r'<[^>]+>', ' ', html)
        text = re.sub(r'[ \t]+', ' ', text or '')
        text = re.sub(r'\n{3,}', '\n\n', text).strip()
        return text[:max_chars]
    except Exception as exc:
        logger.info(f"Article fetch failed for {url}: {exc}")
        return ''


def gather_sources(question: str, max_sources: int = 5) -> List[Dict[str, Any]]:
    """Search + fetch + extract the best live sources for the question."""
    candidates = search_live(question, max_sources)
    if not candidates:
        return []

    def work(item: Dict[str, Any]) -> Dict[str, Any]:
        text = fetch_article_text(item['url'])
        return {**item, 'text': text}

    with ThreadPoolExecutor(max_workers=min(5, len(candidates))) as pool:
        enriched = list(pool.map(work, candidates))

    sources: List[Dict[str, Any]] = []
    for item in enriched:
        text = item.get('text') or ''
        snippet = item.get('snippet') or ''
        if len(text) < 120:
            text = snippet
        if not text:
            continue
        item['excerpt'] = re.sub(r'\s+', ' ', (snippet or text))[:300]
        item['text'] = text[:MAX_ARTICLE_CHARS]
        sources.append(item)

    # Prefer official/external domains over search/aggregator URLs and pages with real text
    def rank(s: Dict[str, Any]) -> tuple:
        host = urllib.parse.urlparse(s['url']).netloc.lower()
        aggregator = any(x in host for x in ('google.', 'bing.', 'duckduckgo.', 'facebook.', 'twitter.', 'x.com'))
        return (0 if len(s.get('text') or '') > 600 else 1, 1 if aggregator else 0, 0 if s.get('date') else 1)

    sources.sort(key=rank)
    return sources[:max_sources]


# ---------------------------------------------------------------------------
# 3. LLM forecast
# ---------------------------------------------------------------------------

SYSTEM_PROMPT = (
    "You are a rigorous forecasting and risk-analysis engine embedded in the MiroFish prediction app. "
    "Given a user's question and real, freshly retrieved news sources, produce a concrete, calibrated forecast "
    "of what is likely to happen and how events will unfold. "
    "Be specific and evidence-grounded, cite sources with [n] in descriptions where relevant, state uncertainty "
    "honestly, and never invent quotes or facts that are not in the sources or sensible inference. "
    "Write everything in clear English. Output ONLY a single valid JSON object - no markdown fences, no commentary, "
    "no trailing text."
)


def _build_messages(question: str, sources: List[Dict[str, Any]]) -> List[Dict[str, str]]:
    now = datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')
    blocks: List[str] = []
    used = 0
    for idx, src in enumerate(sources, 1):
        body = re.sub(r'\s+', ' ', src.get('text') or src.get('snippet') or '').strip()
        meta = f"[{idx}] {src.get('title')} - {src.get('source')}"
        if src.get('date'):
            meta += f" ({src.get('date')})"
        block = f"{meta}\nURL: {src.get('url')}\n{body[:1500]}"
        if used + len(block) > MAX_SOURCE_CHARS_IN_PROMPT and blocks:
            break
        blocks.append(block)
        used += len(block)

    if blocks:
        sources_text = "\n\n".join(blocks)
    else:
        sources_text = "(No live sources could be retrieved. Rely only on well-established general knowledge and lower your confidence accordingly.)"

    user_prompt = f"""QUESTION:
{question}

LIVE SOURCES (retrieved {now}):
{sources_text}

Produce a forecast as one JSON object with EXACTLY this structure and keys:
{{
  "headline": "one-line prediction headline",
  "short_answer": "direct 3-5 sentence answer to the question with the most likely outcome",
  "confidence": 0,
  "time_horizon": "the time window this forecast covers",
  "scenarios": [
    {{"name": "short scenario name", "probability": 0, "description": "what happens and why", "signals": ["early signal 1", "early signal 2"]}},
    {{"name": "short scenario name", "probability": 0, "description": "what happens and why", "signals": ["early signal 1", "early signal 2"]}},
    {{"name": "short scenario name", "probability": 0, "description": "what happens and why", "signals": ["early signal 1", "early signal 2"]}}
  ],
  "key_factors": [
    {{"factor": "short factor name", "direction": "supports|opposes|mixed", "impact": "high|medium|low", "detail": "one sentence"}}
  ],
  "actors": [
    {{"actor": "person/group/institution", "stance": "their position", "likely_action": "what they will probably do next"}}
  ],
  "timeline": [
    {{"window": "e.g. next 24-48 hours", "expected": "expected event or development"}}
  ],
  "indicators": ["specific observable indicator to watch"],
  "risks": ["key uncertainty that could falsify this forecast"]
}}

Rules:
- "confidence" is an integer from 0 to 100 for the overall forecast.
- Provide exactly 3 scenarios; their integer "probability" values must sum to exactly 100.
- Provide 4-6 key_factors, 3-7 actors, 3-5 timeline entries, 4-6 indicators and 2-4 risks.
- Use the live sources as evidence and cite them like [1], [2] inside descriptions/details.
- Keep every string concise so the whole JSON stays under roughly 1100 words.
- Output ONLY the JSON object."""
    return [
        {'role': 'system', 'content': SYSTEM_PROMPT},
        {'role': 'user', 'content': user_prompt},
    ]


def _strip_fences(text: str) -> str:
    text = (text or '').strip()
    text = re.sub(r'^```(?:json)?\s*', '', text, flags=re.IGNORECASE)
    text = re.sub(r'\s*```$', '', text)
    start = text.find('{')
    end = text.rfind('}')
    if start != -1 and end != -1 and end > start:
        return text[start:end + 1]
    return text


def _repair_truncated_json(text: str) -> str:
    """Best-effort completion of a truncated JSON object (closes strings/brackets)."""
    text = _strip_fences(text)
    out: List[str] = []
    stack: List[str] = []
    in_str = False
    esc = False
    for ch in text:
        out.append(ch)
        if in_str:
            if esc:
                esc = False
            elif ch == '\\':
                esc = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
        elif ch in '{[':
            stack.append('}' if ch == '{' else ']')
        elif ch in '}]':
            if stack:
                stack.pop()
    # Drop a dangling trailing comma or colon/partial key
    trimmed = ''.join(out).rstrip()
    if in_str:
        if trimmed.endswith('\\'):
            trimmed = trimmed[:-1]
        trimmed += '"'
    trimmed = trimmed.rstrip()
    while True:
        t2 = trimmed.rstrip()
        if t2.endswith(','):
            trimmed = t2[:-1]
            continue
        # incomplete key/value after a colon with nothing after it
        m = re.search(r'[,{]\s*"[^"]*"\s*:\s*$', t2)
        if m:
            trimmed = t2[:m.start()] if t2[m.start()] in ',{' else t2
            trimmed = trimmed.rstrip().rstrip(',')
            continue
        # incomplete key with no colon
        m2 = re.search(r'[,{]\s*"[^"]*"\s*$', t2)
        if m2 and not t2.rstrip().endswith('}'):
            trimmed = t2[:m2.start()] + ('{' if t2[m2.start()] == '{' else '')
            continue
        break
    return trimmed + ''.join(reversed(stack))


def _parse_json(raw: str) -> Dict[str, Any]:
    cleaned = _strip_fences(raw)
    try:
        obj = json.loads(cleaned)
        if isinstance(obj, dict):
            return obj
    except Exception:
        pass
    repaired = _repair_truncated_json(raw)
    try:
        obj = json.loads(repaired)
        if isinstance(obj, dict):
            logger.warning("Recovered a truncated prediction JSON via repair")
            return obj
    except Exception as exc:
        logger.error(f"Could not parse LLM JSON even after repair: {exc}")
    raise ValueError('The model did not return valid JSON')


def _as_int(value: Any, default: int = 0) -> int:
    try:
        return int(round(float(value)))
    except Exception:
        return default


def _normalise_prediction(obj: Dict[str, Any], question: str) -> Dict[str, Any]:
    def as_list(value: Any) -> List[Any]:
        return value if isinstance(value, list) else []

    scenarios: List[Dict[str, Any]] = []
    for s in as_list(obj.get('scenarios'))[:5]:
        if not isinstance(s, dict):
            continue
        scenarios.append({
            'name': str(s.get('name') or 'Scenario').strip(),
            'probability': max(0, _as_int(s.get('probability'), 0)),
            'description': str(s.get('description') or '').strip(),
            'signals': [str(x).strip() for x in as_list(s.get('signals')) if str(x).strip()][:5],
        })
    if not scenarios:
        scenarios = [{'name': 'Most likely path', 'probability': 100, 'description': str(obj.get('short_answer') or ''), 'signals': []}]
    total = sum(s['probability'] for s in scenarios)
    if total <= 0:
        share = 100 // len(scenarios)
        for i, s in enumerate(scenarios):
            s['probability'] = share if i < len(scenarios) - 1 else 100 - share * (len(scenarios) - 1)
    elif total != 100:
        running = 0
        for i, s in enumerate(scenarios):
            if i < len(scenarios) - 1:
                s['probability'] = int(round(s['probability'] * 100 / total))
                running += s['probability']
            else:
                s['probability'] = max(0, 100 - running)
    for s in scenarios:
        s['probability'] = max(0, min(100, s['probability']))

    key_factors = []
    for f in as_list(obj.get('key_factors'))[:8]:
        if isinstance(f, dict):
            key_factors.append({
                'factor': str(f.get('factor') or '').strip(),
                'direction': str(f.get('direction') or 'mixed').strip().lower(),
                'impact': str(f.get('impact') or 'medium').strip().lower(),
                'detail': str(f.get('detail') or '').strip(),
            })

    actors = []
    for a in as_list(obj.get('actors'))[:10]:
        if isinstance(a, dict):
            actors.append({
                'actor': str(a.get('actor') or '').strip(),
                'stance': str(a.get('stance') or '').strip(),
                'likely_action': str(a.get('likely_action') or '').strip(),
            })

    timeline = []
    for t in as_list(obj.get('timeline'))[:8]:
        if isinstance(t, dict):
            timeline.append({
                'window': str(t.get('window') or '').strip(),
                'expected': str(t.get('expected') or '').strip(),
            })

    def str_list(value: Any, limit: int = 8) -> List[str]:
        return [str(x).strip() for x in as_list(value) if str(x).strip()][:limit]

    return {
        'headline': str(obj.get('headline') or 'Forecast').strip()[:220],
        'short_answer': str(obj.get('short_answer') or '').strip(),
        'confidence': max(0, min(100, _as_int(obj.get('confidence'), 50))),
        'time_horizon': str(obj.get('time_horizon') or '').strip(),
        'scenarios': scenarios,
        'key_factors': key_factors,
        'actors': actors,
        'timeline': timeline,
        'indicators': str_list(obj.get('indicators'), 8),
        'risks': str_list(obj.get('risks'), 6),
    }


def _llm_forecast(question: str, sources: List[Dict[str, Any]]) -> Dict[str, Any]:
    messages = _build_messages(question, sources)
    llm = LLMClient()
    raw = llm.chat(
        messages=messages,
        temperature=0.35,
        max_tokens=2400,
        response_format={'type': 'json_object'},
    )
    return _parse_json(raw)


# ---------------------------------------------------------------------------
# 4. Storage + public API
# ---------------------------------------------------------------------------

def _save_record(record: Dict[str, Any]) -> None:
    os.makedirs(PREDICTIONS_DIR, exist_ok=True)
    path = os.path.join(PREDICTIONS_DIR, f"{record['id']}.json")
    with open(path, 'w', encoding='utf-8') as fh:
        json.dump(record, fh, ensure_ascii=False, indent=1)


def build_prediction(question: str, max_sources: int = 5) -> Dict[str, Any]:
    """Run the full live-research + forecast pipeline and persist the result."""
    started = time.time()
    question = question.strip()
    logger.info(f"Live prediction requested: {question[:140]}")

    sources = gather_sources(question, max_sources)
    logger.info(f"Live research: {len(sources)} sources gathered in {time.time() - started:.1f}s")

    warning = None
    if not sources:
        warning = 'No live sources could be retrieved; the forecast relies on general knowledge only.'
        logger.warning(warning)

    prediction = _normalise_prediction(_llm_forecast(question, sources), question)

    now = datetime.now(timezone.utc)
    record = {
        'id': 'pred_' + now.strftime('%Y%m%d_%H%M%S') + '_' + uuid.uuid4().hex[:6],
        'question': question,
        'created_at': now.isoformat(),
        'model': getattr(Config, 'LLM_MODEL_NAME', '') or '',
        'elapsed_seconds': round(time.time() - started, 1),
        'warning': warning,
        'sources': [
            {
                'title': s.get('title') or '',
                'url': s.get('url') or '',
                'source': s.get('source') or '',
                'date': s.get('date') or '',
                'excerpt': s.get('excerpt') or '',
            }
            for s in sources
        ],
        'prediction': prediction,
    }
    _save_record(record)
    logger.info(f"Live prediction ready: {record['id']} in {record['elapsed_seconds']}s")
    return record


def list_predictions(limit: int = 20) -> List[Dict[str, Any]]:
    """Return recent predictions (newest first), without long text fields."""
    if not os.path.isdir(PREDICTIONS_DIR):
        return []
    records: List[Dict[str, Any]] = []
    for name in os.listdir(PREDICTIONS_DIR):
        if not name.endswith('.json'):
            continue
        try:
            with open(os.path.join(PREDICTIONS_DIR, name), 'r', encoding='utf-8') as fh:
                rec = json.load(fh)
            rec.pop('sources', None)
            records.append(rec)
        except Exception:
            continue
    records.sort(key=lambda r: r.get('created_at') or '', reverse=True)
    return records[:limit]


def get_prediction(prediction_id: str) -> Dict[str, Any] | None:
    if not re.fullmatch(r'pred_[A-Za-z0-9_]+', prediction_id or ''):
        return None
    path = os.path.join(PREDICTIONS_DIR, f'{prediction_id}.json')
    if not os.path.isfile(path):
        return None
    try:
        with open(path, 'r', encoding='utf-8') as fh:
            return json.load(fh)
    except Exception:
        return None
