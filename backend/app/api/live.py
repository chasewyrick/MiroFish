"""
Live-web prediction API ("Ask & Predict")

POST /api/live/predict                {question, max_sources?}  -> structured forecast
POST /api/live/search                 {question, max_results?}  -> live sources only
GET  /api/live/predictions                                          -> recent predictions
GET  /api/live/predictions/<prediction_id>                          -> one full prediction
"""

from flask import jsonify, request

from . import live_bp
from ..services import live_predictor
from ..utils.logger import get_logger

logger = get_logger('mirofish.api.live')


@live_bp.route('/predict', methods=['POST'])
def predict():
    data = request.get_json(silent=True) or {}
    question = str(data.get('question') or '').strip()
    if len(question) < 6:
        return jsonify({
            'success': False,
            'error': 'Please enter a question to predict (at least a few words).',
        }), 400
    question = question[:600]
    try:
        max_sources = max(1, min(int(data.get('max_sources', 5)), 8))
    except Exception:
        max_sources = 5

    try:
        record = live_predictor.build_prediction(question, max_sources=max_sources)
    except Exception as exc:
        logger.error(f"Live prediction failed: {exc}", exc_info=True)
        return jsonify({'success': False, 'error': str(exc)}), 500
    return jsonify({'success': True, 'data': record})


@live_bp.route('/search', methods=['POST'])
def search():
    data = request.get_json(silent=True) or {}
    question = str(data.get('question') or '').strip()
    if len(question) < 3:
        return jsonify({'success': False, 'error': 'Please provide a question/query.'}), 400
    try:
        max_results = max(1, min(int(data.get('max_results', 5)), 10))
    except Exception:
        max_results = 5
    try:
        sources = live_predictor.gather_sources(question[:300], max_results)
    except Exception as exc:
        logger.error(f"Live search failed: {exc}", exc_info=True)
        return jsonify({'success': False, 'error': str(exc)}), 500
    return jsonify({'success': True, 'data': {'sources': sources}})


@live_bp.route('/predictions', methods=['GET'])
def predictions():
    try:
        limit = max(1, min(int(request.args.get('limit', 20)), 50))
    except Exception:
        limit = 20
    return jsonify({'success': True, 'data': live_predictor.list_predictions(limit)})


@live_bp.route('/predictions/<prediction_id>', methods=['GET'])
def prediction_detail(prediction_id):
    record = live_predictor.get_prediction(prediction_id)
    if not record:
        return jsonify({'success': False, 'error': 'Prediction not found'}), 404
    return jsonify({'success': True, 'data': record})
