import { Provider } from '../Provider'
import { Container, Inject } from '../../Container'
import { AppConfig } from '../Config'
import { App, WebSocket as uWebSocket } from 'uWebSockets.js'
import { TextDecoder } from 'util'
import { ErrorHandlerInterface, HttpError, Response } from '../../Router/Http'
import { ActionErrorResponse, Handler, WebSocket, WebSocketServer } from '../../Router/Websockets'
import { ActionRequest, ActionResponse } from '@Typetron/Router/Websockets'
import { Request } from '@Typetron/Router/Websockets/Request'

enum WebsocketMessageStatus {
    OK = 'OK',
    Error = 'Error',
}

export class WebsocketsProvider extends Provider {

    @Inject()
    appConfig: AppConfig

    @Inject()
    handler: Handler

    @Inject()
    errorHandler: ErrorHandlerInterface

    register(): void | Promise<void> {
        const port = this.appConfig.websocketsPort

        if (!port) {
            throw new Error('Please define a port for the Websockets server.')
        }

        const stringDecoder = new TextDecoder()

        // When a WebSocket connection closes, actions already in progress may finish, but the provider skips their success and error responses.
        //     This also applies when the connection closes during error handling. Responses are not retried or sent to a replacement connection.
        const closedSockets = new WeakSet<uWebSocket<any>>()

        const app = App().get('/*', res => {
            res.cork(() => {
                res.end('Typetron Websockets server. Please do not use this url. Work in progress')
            })
        }).ws('/', {

            /* There are many common helper features */
            idleTimeout: 40,
            maxBackpressure: 1024 * 1000 * 5,   // 5 MB tolerance is safer
            // maxPayloadLength: 1024 * 1000 * 20, // 20 MB per message
            // compression: DEDICATED_COMPRESSOR_3KB,
            // compression: DISABLED,
            maxPayloadLength: 64 * 1024 * 1024,

            open: (socket: uWebSocket<any>) => {
                const socketWrapper = new WebSocket(socket, this.app.createChildContainer('connection'))
                this.handler.onOpen?.run(socketWrapper.connection.container, {})
            },
            close: async (socket: uWebSocket<any>, code, message) => {
                closedSockets.add(socket)
                console.info('connection closed', code, Buffer.from(message).toString())
                const extendedSocket = socket as uWebSocket<any> & {container: Container}
                await this.handler.onClose?.run(extendedSocket.container, {}).catch(error => {
                    console.info('socket close error ->', error)
                })
            },

            /* For brevity we skip the other actions (upgrade, open, ping, pong, close) */
            message: async (socket, message, isBinary) => {
                let data: ActionRequest
                try {
                    const jsonData = stringDecoder.decode(message)
                    data = JSON.parse(jsonData)
                } catch (_error) {
                    const error = _error as Error
                    const errorMessage = {
                        message: {
                            message: error.message,
                            stack: this.appConfig.debug ? error.stack?.split('\n') ?? ['<could not generate stack>'] : undefined
                        },
                        status: WebsocketMessageStatus.Error
                    }
                    if (closedSockets.has(socket)) {
                        return
                    }
                    socket.cork(() => {
                        socket.send(JSON.stringify(errorMessage), isBinary, true)
                    })
                    return
                }

                try {
                    const extendedSocket = socket as uWebSocket<any> & {container: Container}
                    const response = await this.handleAction(extendedSocket.container, data)
                    const action = data.action
                    const sentResponse: ActionResponse<unknown> = {

                        action,
                        message: response.body,
                        status: WebsocketMessageStatus.OK,

                        $id: data['$id']
                    }
                    if (response.status >= 200 && response.status <= 399) {
                        sentResponse.status = WebsocketMessageStatus.OK
                    } else {
                        sentResponse.status = WebsocketMessageStatus.Error
                    }

                    if (closedSockets.has(socket)) {
                        return
                    }
                    socket.cork(() => {
                        socket.send(JSON.stringify(sentResponse), isBinary, true)
                    })

                } catch (err) {
                    const error = err as HttpError
                    const response = await this.errorHandler.handle(error) as Response<unknown>
                    const text = this.errorText(response.body, error)
                    const errorMessage: ActionErrorResponse = {
                        action: data.action,
                        status: WebsocketMessageStatus.Error,
                        message: {
                            message: text,
                            stack: this.appConfig.debug ? error.stack?.split('\n') ?? ['could not generate stack'] : undefined
                        },
                        '$id': data['$id'],
                    }
                    // The full error stays in the server logs; clients get the stack only in debug mode
                    console.error({action: data.action, message: text, stack: error.stack?.split('\n')})
                    if (closedSockets.has(socket)) {
                        return
                    }
                    socket.cork(() => {
                        socket.send(JSON.stringify(errorMessage), isBinary, true)
                    })
                }

            },
            dropped: (ws, message) => {
                const decodedMessage = stringDecoder.decode(message)
                let loggedMessage: unknown
                try {
                    loggedMessage = JSON.parse(decodedMessage, (_key, value: unknown) =>
                        typeof value === 'string' ? value.slice(0, 200) : value)
                } catch {
                    loggedMessage = decodedMessage.slice(0, 200)
                }
                console.info('socket dropped', ws.getUserData(), loggedMessage)
            }

        }).listen(port, (listenSocket) => {
            if (listenSocket) {
                console.info(`Websocket server started on port ${port}`)
            }
        })

        this.app.set(WebSocketServer, new WebSocketServer(app))
    }

    private async handleAction(container: Container, {action, message, '$id': id}: ActionRequest) {
        const request = new Request(action, message?.body, id)

        // TODO find a way to save parameters so they can be retrieved easily in the Resolvers (check routeEntity resolver for example)
        message?.parameters?.forEach(parameter => {
            request.parameters[String.random(15)] = parameter
        })
        return this.handler.handle(container, request)
    }

    /** The error handler's body is a string in production and {message, stack} in debug mode */
    private errorText(body: unknown, error: HttpError): string {
        if (typeof body === 'string') {
            return body
        }
        if (body && typeof body === 'object' && 'message' in body) {
            const message = (body as {message: unknown}).message
            return typeof message === 'string' ? message : JSON.stringify(message)
        }
        return String(error.content ?? error.message)
    }
}
