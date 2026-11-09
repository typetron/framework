import { suite, test } from '@testdeck/mocha'
import { expect } from 'chai'
import { ErrorHandler, Http } from '../../Router/Http'
import { RouteNotFoundError } from '../../Router'
import { EntityNotFoundError } from '../../Database/EntityNotFoundError'
import { Entity } from '../../Database'
import { AppConfig } from '../../Framework/Config'

@suite
class ErrorHandlerTest {

    @test
    'responds with not found for missing routes and entities, in both modes'() {
        for (const debug of [false, true]) {
            const handler = this.handler(debug)

            expect(handler.handle(new RouteNotFoundError('[GET] /missing')).status).to.equal(Http.Status.NOT_FOUND)
            expect(handler.handle(new EntityNotFoundError(Entity, 'User 1 not found')).status).to.equal(Http.Status.NOT_FOUND)
            expect(handler.handle(new Error('Invalid input')).status).to.equal(Http.Status.BAD_REQUEST)
        }
    }

    private handler(debug: boolean) {
        const handler = new ErrorHandler()
        handler.appConfig = {debug} as AppConfig
        return handler
    }
}
