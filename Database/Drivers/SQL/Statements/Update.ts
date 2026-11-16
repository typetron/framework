import { wrap } from '../../../Helpers'
import { BaseStatement } from './BaseStatement'

export class Update extends BaseStatement {

    get columns() {
        const columns = []
        const values = this.components.update || {}
        for (const column in values) {
            if (values.hasOwnProperty(column)) {
                this.bindings.push(values[column])
                columns.push(`${wrap(column)} = ?`)
            }
        }
        return columns.join(', ')
    }

    toSQL() {
        // SET values are bound before the conditions
        const columns = this.columns
        const where = this.conditionsFor('UPDATE')
        return `
            UPDATE
                ${this.table}
            SET ${columns}
                    ${where} ${this.orders} ${this.limit}
        `
    }
}
