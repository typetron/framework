import { BaseStatement } from './BaseStatement'

export class Delete extends BaseStatement {

    toSQL() {
        const where = this.conditionsFor('DELETE')
        return `
            DELETE
            FROM ${this.table} ${where} ${this.orders} ${this.limit}
        `
    }

}
