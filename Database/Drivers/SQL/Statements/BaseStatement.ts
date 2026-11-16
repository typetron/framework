import { checkDirection, checkOperator, wrap } from '../../../Helpers'
import { joinClauses } from '../../../Types'
import { Statement } from '../../Statement'

export abstract class BaseStatement extends Statement {

    get table() {
        return wrap(this.components.table || '')
    }

    /** The conditions without the WHERE keyword; empty when there are none */
    get wheres() {
        const wheres = this.components.wheres || []
        const scoped = this.components.scopedWheres ?? 0
        const scope = joinClauses(wheres.slice(0, scoped))
        const rest = joinClauses(wheres.slice(scoped))
        this.bindings = this.bindings.concat(scope.values, rest.values)

        return scope.sql && rest.sql ? `(${scope.sql}) AND (${rest.sql})` : scope.sql || rest.sql
    }

    get whereClause() {
        const wheres = this.wheres
        return wheres ? `WHERE ${wheres}` : ''
    }

    get joins() {
        return this.components.joins.map(join => {
            return `${join.type} JOIN ${wrap(join.table)} ON ${wrap(join.first)} ${checkOperator(join.operator)} ${wrap(join.second)}`
        }).join(' ')
    }

    get limit() {
        const limit = this.components.limit
        return limit ? `LIMIT ${limit.from}` + (limit.count ? `, ${limit.count}` : '') : ''
    }

    get orders() {
        if (!this.components.orders?.length) {
            return ''
        }

        return 'ORDER BY ' + this.components.orders.map(order => `${wrap(order[0])} ${checkDirection(order[1])}`).join(', ')
    }

    get groups() {
        if (!this.components.groups.length) {
            return ''
        }

        return `GROUP BY ` + this.components.groups.map(column => wrap(column)).join(', ')
    }

    get having() {
        return ''
    }

    /** DELETE and UPDATE refuse to touch every row unless the query asked for it with allRows() */
    protected conditionsFor(statement: string): string {
        const where = this.whereClause
        if (!where && !this.components.allRows) {
            throw new Error(`${statement} on '${this.components.table}' has no conditions. Add a where(), or call allRows() to affect every row`)
        }
        return where
    }

    abstract toSQL(): string;

    toString() {
        return this.toSQL()
    }
}
