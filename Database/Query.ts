import {
    BooleanOperator,
    Components,
    Direction,
    JoinType,
    Operator,
    SqlValue,
    SqlValueMap,
    Where,
    WhereBetween,
    WhereFunction,
    WhereIn,
    WhereLike,
    WhereNested,
    WhereNull,
    WhereSubSelect,
    WhereValue
} from './Types'
import { Connection } from './Connection'
import { StringExpression } from './StringExpression'
import { Statement } from './Drivers/Statement'
import { Constructor } from '@Typetron/Support'
import { Expression } from './Expression'
import { checkDirection, isOperator } from './Helpers'

export class Query<T = {}> extends Expression {
    static connection: Connection

    private statementType: Constructor<Statement> = Query.connection.driver.statements.select

    private useDistinct = false

    private components: Components = {
        table: '',
        distinct: false,
        columns: [],
        joins: [],
        wheres: [],
        groups: [],
        orders: [],
        having: [],
    }

    get statement(): Statement {
        return new this.statementType(this.components)
    }

    static table<T = object>(table: string): Query<T> {
        return (new this() as Query<T>).table(table)
    }

    static from<T = {}>(table: string) {
        return Query.table<T>(table)
    }

    static truncate(table: string) {
        return Query.connection.truncate(table)
    }

    truncate() {
        return Query.truncate(this.components.table)
    }

    getBindings() {
        const statement = this.statement
        statement.toSQL()
        return statement.bindings
    }

    toSQL() {
        return this.statement.toSQL().replace(/\s{2,}/g, ' ').trim()
    }

    async get<K extends keyof T>(...columns: (K | string | StringExpression)[]): Promise<T[]> {
        return Query.connection.get(this.select(...(columns.length ? columns : this.components.columns)))
    }

    async run<K extends keyof T>(): Promise<void> {
        await Query.connection.run(this as Query<{}>)
    }

    table(table: string) {
        this.components.table = table

        return this
    }

    from(table: string) {
        return this.table(table)
    }

    async first<K extends keyof T>(...columns: (K | string | StringExpression)[]): Promise<T | undefined> {
        return Query.connection.first(this.select(...(columns.length ? columns : this.components.columns)))
    }

    select<K extends keyof T>(...columns: (K | string | StringExpression)[]) {
        this.statementType = Query.connection.driver.statements.select
        this.components.columns = columns as string[]

        return this
    }

    where<K extends keyof T>(
        column: K | string | WhereFunction,
        operator?: Operator | Query | WhereValue | WhereFunction | T[K],
        value?: Query | WhereValue | WhereFunction | T[K],
        boolean: BooleanOperator = 'AND'
    ): this {
        // where(query => query.where(...).orWhere(...)): one parenthesized condition
        if (typeof column === 'function') {
            const nested = new Query()
            column(nested)
            this.components.wheres.push(new WhereNested(nested.components.wheres, boolean))
            return this
        }

        // A missing value must never turn into a different condition, or into no condition at all
        if (value === undefined) {
            if (isOperator(operator)) {
                throw new Error(`where('${String(column)}', '${String(operator)}') got an undefined value. Use whereNull() for NULL`)
            }
            value = operator
            operator = '=' as Operator
        }
        if (value === undefined) {
            throw new Error(`where('${String(column)}') got an undefined value. Use whereNull() for NULL`)
        }

        if (value instanceof Query) {
            this.components.wheres.push(new WhereSubSelect(column as string, operator as Operator, value, boolean))
            return this
        }

        if (typeof value === 'function') {
            const query = new Query()
            // @ts-ignore
            value(query)
            this.components.wheres.push(new WhereSubSelect(column as string, operator as Operator, query, boolean))
            return this
        }

        // this.bindings.push(value);
        // const where = new Where();
        // where.boolean = this.components.wheres.length ? boolean : 'WHERE';
        // this.components.wheres.push({
        //     column, operator, value, boolean
        // });

        // Never drop a condition silently: a missing filter turns the query into "every row".
        if (value === null) {
            if (operator === '=' || operator === 'IS') {
                return this.whereNull(column, boolean)
            }
            if (operator === '!=') {
                return this.whereNotNull(column, boolean)
            }
            throw new Error(`where('${String(column)}', '${String(operator)}', null) is not supported. Use whereNull() or whereNotNull()`)
        }

        if (typeof value === 'object' && !(value instanceof Date)) {
            throw new Error(`where('${String(column)}') got an unsupported ${Array.isArray(value) ? 'array (use whereIn())' : 'object'} value`)
        }

        this.components.wheres.push(new Where(column as string, operator as Operator, value as WhereValue, boolean))

        return this
    }

    orWhere<K extends keyof T>(column: K | string | WhereFunction, operator?: Operator | WhereValue | T[K], value?: WhereValue | T[K]): this {
        return this.where(column, operator, value, 'OR')
    }

    andWhere<K extends keyof T>(column: K | string | WhereFunction, operator?: Operator | WhereValue | T[K], value?: WhereValue | T[K]): this {
        return this.where(column, operator, value)
    }

    /** Opts in to a DELETE or UPDATE without conditions, which otherwise throws */
    allRows(): this {
        this.components.allRows = true
        return this
    }

    /** The conditions so far always apply: a later orWhere() can't widen the query past them (relation queries) */
    scopeWheres(): this {
        this.components.scopedWheres = this.components.wheres.length
        return this
    }

    whereIn<K extends keyof T>(
        column: K | string,
        values: Query | WhereFunction | WhereValue[] | T[K][],
        boolean: BooleanOperator = 'AND',
        not = false
    ): this {
        if (values instanceof Query) {
            this.components.wheres.push(new WhereSubSelect(column as string, not ? 'NOT IN' : 'IN', values, boolean))
            return this
        }
        if (typeof values === 'function') {
            const query = new Query()
            values(query)
            this.components.wheres.push(new WhereSubSelect(column as string, not ? 'NOT IN' : 'IN', query, boolean))
            return this
        }
        this.components.wheres.push(new WhereIn(column as string, values as WhereValue[], boolean, not))

        return this
    }

    andWhereIn<K extends keyof T>(column: K | string, values: SqlValue[]): this {
        return this.whereIn(column, values)
    }

    andWhereNotIn<K extends keyof T>(column: K | string, values: SqlValue[]): this {
        return this.whereIn(column, values, 'AND', true)
    }

    whereLike<K extends keyof T>(column: K | string, value: SqlValue, boolean: BooleanOperator = 'AND', not = false): this {
        this.components.wheres.push(new WhereLike(column as string, value, boolean, not))

        return this
    }

    whereNotIn<K extends keyof T>(
        column: K | string,
        values: Query | WhereFunction | WhereValue[] | T[K][],
        boolean: BooleanOperator = 'AND'
    ): this {
        return this.whereIn(column, values, boolean, true)
    }

    orWhereIn<K extends keyof T>(column: K | string, values: SqlValue[]): this {
        return this.whereIn(column, values, 'OR')
    }

    orWhereNotIn<K extends keyof T>(column: K | string, values: SqlValue[]): this {
        return this.whereIn(column, values, 'OR', true)
    }

    orWhereLike<K extends keyof T>(column: K | string, value: SqlValue, not = false): this {
        return this.whereLike(column, value, 'OR', not)
    }

    orWhereNotLike<K extends keyof T>(column: K | string, value: SqlValue): this {
        return this.whereLike(column, value, 'OR', true)
    }

    whereBetween<K extends keyof T>(column: K | string, values: [SqlValue, SqlValue], boolean: BooleanOperator = 'AND', not = false): this {
        this.components.wheres.push(new WhereBetween(column as string, values, boolean, not))

        return this
    }

    whereNotBetween<K extends keyof T>(column: K | string, values: [SqlValue, SqlValue], boolean: BooleanOperator = 'AND'): this {
        return this.whereBetween(column, values, boolean, true)
    }

    orWhereBetween<K extends keyof T>(column: K | string, values: [SqlValue, SqlValue]): this {
        return this.whereBetween(column, values, 'OR')
    }

    orWhereNotBetween<K extends keyof T>(column: K | string, values: [SqlValue, SqlValue]): this {
        return this.whereBetween(column, values, 'OR', true)
    }

    whereNull<K extends keyof T>(column: K | string, boolean: BooleanOperator = 'AND', not = false): this {
        this.components.wheres.push(new WhereNull(column as string, boolean, not))

        return this
    }

    andWhereNull<K extends keyof T>(column: K | string): this {
        return this.whereNull(column)
    }

    whereNotNull<K extends keyof T>(column: K | string, boolean: BooleanOperator = 'AND'): this {
        return this.whereNull(column, boolean, true)
    }

    andWhereNotNull<K extends keyof T>(column: K | string, boolean: BooleanOperator = 'AND'): this {
        return this.whereNotNull(column, boolean)
    }

    orWhereNull<K extends keyof T>(column: K | string): this {
        return this.whereNull(column, 'OR')
    }

    orWhereNotNull<K extends keyof T>(column: K | string): this {
        return this.whereNull(column, 'OR', true)
    }

    distinct(value = true) {
        this.components.distinct = value

        return this
    }

    join(table: string, first: string, operator: Operator, second: string, type: keyof typeof JoinType = JoinType.INNER) {
        this.components.joins.push({type, table, first, operator, second})

        return this
    }

    innerJoin(table: string, first: string, operator: Operator, second: string) {
        return this.join(table, first, operator, second, JoinType.INNER)
    }

    leftJoin(table: string, first: string, operator: Operator, second: string) {
        return this.join(table, first, operator, second, JoinType.LEFT)
    }

    rightJoin(table: string, first: string, operator: Operator, second: string) {
        return this.join(table, first, operator, second, JoinType.RIGHT)
    }

    /** Adds to the existing order, so orderBy(a).orderBy(b) sorts by a, then b */
    orderBy<K extends keyof T>(column: K | string | [string | K, Direction][], direction: Direction = 'ASC') {
        const orders = typeof column === 'string' ? [[column, direction]] : column
        this.components.orders = this.components.orders.concat(
            (orders as [string, Direction][]).map(([name, order]) => [name, checkDirection(order)] as [string, Direction])
        )

        return this
    }

    groupBy<K extends keyof T>(...columns: (K | string) []) {
        this.components.groups = columns as string[]

        return this
    }

    addSelect<K extends keyof T>(...columns: (K | string | StringExpression)[]) {
        this.components.columns = this.components.columns.concat(columns as string[])

        return this
    }

    /** Counts without changing this query, so it can still be used for get() afterwards */
    async count<K extends keyof T>(...columns: (K | string | StringExpression)[]): Promise<number> {
        const value = await this.withAggregate('COUNT', columns as string[], () =>
            Query.connection.first(this as unknown as Query<{aggregate: number}>)
        )
        return Number(value?.aggregate ?? 0)
    }

    selectCount<K extends keyof T>(...columns: (K | string | StringExpression)[]): this {
        this.components.aggregate = {
            function: 'COUNT',
            columns: columns as string[],
        }
        return this
    }

    async max<K extends keyof T>(column: (K | string | StringExpression), ...columns: (K | string | StringExpression)[]): Promise<T[]> {
        return this.withAggregate('MAX', [column].concat(columns) as string[], () => Query.connection.get(this))
    }

    /** Runs an aggregate on this query's conditions only, then restores it */
    private async withAggregate<R>(name: string, columns: string[], run: () => Promise<R>): Promise<R> {
        const {aggregate, columns: selected, orders, limit} = this.components
        this.components.aggregate = {function: name, columns}
        // Without GROUP BY, selected columns, order and limit don't belong in an aggregate (Postgres rejects them)
        if (!this.components.groups.length) {
            this.components.columns = []
            this.components.orders = []
            this.components.limit = undefined
        }
        try {
            return await run()
        } finally {
            Object.assign(this.components, {aggregate, columns: selected, orders, limit})
        }
    }

    async insert(data: SqlValueMap | SqlValueMap[]) {
        this.statementType = Query.connection.driver.statements.insert

        if (!Array.isArray(data)) {
            data = [data]
        }

        this.components.insert = data

        await this.run()
    }

    async insertOne(data: SqlValueMap): Promise<number> {
        this.statementType = Query.connection.driver.statements.insert

        this.components.insert = [data]

        return await Query.connection.insertOne(this as Query<{}>)
    }

    async delete() {
        this.statementType = Query.connection.driver.statements.delete

        await this.run()
    }

    async update(name: string | keyof T | Record<keyof T, SqlValue> | SqlValueMap, value?: SqlValue) {
        this.statementType = Query.connection.driver.statements.update

        let data: SqlValueMap
        if (typeof name === 'string') {
            data = {[name]: value}
        } else {
            data = name as SqlValueMap
        }

        this.components.update = data

        await this.run()
    }

    limit<K extends keyof T>(from: number, count?: number) {
        this.components.limit = {from, count}

        return this
    }
}
