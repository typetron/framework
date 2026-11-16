import { BaseStatement } from './BaseStatement'
import { wrap } from '../../../Helpers'
import { SqlValue } from '../../../Types'

export class Insert extends BaseStatement {

    /** Every key of every row, in first-seen order; each row's values follow this order */
    get columnNames() {
        return [...new Set((this.components.insert || []).flatMap(row => Object.keys(row)))]
    }

    get columns() {
        return wrap(this.columnNames)
    }

    get values() {
        const columns = this.columnNames
        return (this.components.insert || []).map(row => {
            // A row without a column gets NULL, never the next column's value
            this.bindings = this.bindings.concat(columns.map(column => (column in row ? row[column] : null) as SqlValue))
            return '(' + columns.map(() => '?').join(', ') + ')'
        }).join(', ')
    }

    toSQL() {
        return `INSERT INTO ${this.table} (${this.columns})
                VALUES ${this.values} `
    }
}
