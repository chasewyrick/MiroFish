import service from './index'

/**
 * Ask MiroFish to research the live web and produce a forecast for a question.
 * No document/file upload is required. The local model can take a few minutes,
 * so allow a long timeout (15 min).
 */
export function predictLive(question, maxSources = 5) {
  return service.post(
    '/api/live/predict',
    { question, max_sources: maxSources },
    { timeout: 900000 }
  )
}

/** Fetch one stored prediction (full record with sources). */
export function getPrediction(predictionId) {
  return service.get(`/api/live/predictions/${predictionId}`)
}

/** Recent predictions, newest first (summaries only). */
export function listPredictions(limit = 12) {
  return service.get('/api/live/predictions', { params: { limit } })
}
