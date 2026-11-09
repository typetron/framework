import { HttpError } from './Http/Errors/HttpError'
import { Http } from './Http'

export class RouteNotFoundError extends HttpError {
    constructor(path: string) {
        super(`Route '${path}' not found`, Http.Status.NOT_FOUND)
    }
}
