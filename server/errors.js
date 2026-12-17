// Only messages constructed here (never raw provider errors) go to the browser.
export class ApiError extends Error {
  constructor(message, status = 422, code = 'INVALID_INPUT', retryable = false) {
    super(message)
    this.status = status
    this.code = code
    this.retryable = retryable
  }
}

export function requireValue(condition, message, status, code) {
  if (!condition) throw new ApiError(message, status, code)
}

export function unavailable(message) {
  return new ApiError(message, 503, 'UNAVAILABLE', true)
}
