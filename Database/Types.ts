import { Query } from './Query'
import { StringExpression } from './StringExpression'
import { EntityQuery } from './EntityQuery'
import { checkOperator, wrap } from './Helpers'

export enum Operators {
    '=' = '=',
    '<' = '<',
    '<=' = '<=',
    '>' = '>',
    '>=' = '>=',
    '!=' = '!=',
    'AND' = 'AND',
    'OR' = 'OR',
    'IS' = 'IS',
    'IN' = 'IN',
    'NOT IN' = 'NOT IN',
    'LIKE' = 'LIKE',
    'IS NOT' = 'IS NOT',
}

export enum JoinType {
    INNER = 'INNER',
    LEFT = 'LEFT',
    RIGHT = 'RIGHT'
}

export type BooleanOperator = 'AND' | 'OR' | 'XOR';
export type Operator = keyof typeof Operators;
export type SqlValue = string | number | Date | undefined;
export type SqlValueMap = {[key: string]: SqlValue};

class JoinClause {
    type: keyof typeof JoinType
    table: string
    first: string
    operator: Operator
    second: string
}

export interface BaseComponents {
    table: string;
}

export interface CreateComponents {
    table: string;
    columns: (string | StringExpression)[];
}

export interface SelectComponents extends BaseComponents {
    distinct?: boolean;
    columns: (string | StringExpression)[];
    aggregate?: {
        function: string,
        columns: string[];
    };
    joins: JoinClause[];
    wheres: SqlClause[];
    /** The first `scopedWheres` conditions always apply: later ORs can't escape them (relation queries) */
    scopedWheres?: number;
    /** Lets DELETE and UPDATE run without conditions */
    allRows?: boolean;
    groups: string[];
    orders: [string, Direction][];
    having: Where[];
    limit?: {from: number, count?: number};
}

export interface InsertComponents extends BaseComponents {
    insert?: SqlValueMap[];
}

export interface UpdateComponents extends BaseComponents {
    update?: SqlValueMap;
}

export interface Components extends BaseComponents, SelectComponents, InsertComponents, UpdateComponents, CreateComponents {
}

// export interface SelectComponents extends Components {
//     distinct = false;
//     select: string[] = ['*'];
//     insert?: {};
//     delete?: boolean;
//     joins?: JoinClause[];
//     wheres?: Where[];
//     orderBy?: OrderBy[];
// }

export type WhereFunction = (query: Query) => void;
export type WhereCondition = {[key: string]: string | number};
// export type WhereValue = SqlValue | WhereFunction | WhereCondition;
export type WhereValue = SqlValue;

export type Direction = 'ASC' | 'DESC';

export interface SqlClause {
    toSql(): string;

    getValues(): SqlValue[];
}

class SqlExpression implements SqlClause {
    constructor(private sql: string, private values: SqlValue[] = []) {}

    toSql() {
        return this.sql
    }

    getValues() {
        return this.values
    }
}

export class WhereExpression extends SqlExpression {
    constructor(public column: string, public expression: SqlExpression, public boolean: BooleanOperator) {
        super(`${boolean} ${wrap(column)} ${expression.toSql()}`, expression.getValues())
    }
}

export class Where extends WhereExpression {
    constructor(column: string, operator: Operator, value: SqlValue, boolean: BooleanOperator) {
        super(column, new SqlExpression(`${checkOperator(operator)} ?`, [value]), boolean)
    }
}

/** Joins clauses into one condition; the first clause's own AND/OR is dropped */
export function joinClauses(clauses: SqlClause[]): {sql: string, values: SqlValue[]} {
    return {
        sql: clauses.map(clause => clause.toSql()).filter(Boolean).join(' ').replace(/^(and |or |xor )/i, ''),
        values: clauses.flatMap(clause => clause.getValues()),
    }
}

/** `where(query => ...)`: the inner conditions in parentheses, so their ORs stay inside */
export class WhereNested extends SqlExpression {
    constructor(clauses: SqlClause[], boolean: BooleanOperator) {
        const {sql, values} = joinClauses(clauses)
        super(sql ? `${boolean} (${sql})` : '', values)
    }
}

export class WhereBetween extends WhereExpression {
    constructor(column: string, values: [SqlValue, SqlValue], boolean: BooleanOperator, not = false) {
        super(column, new SqlExpression(`${not ? 'NOT ' : ''}BETWEEN ? AND ?`, values), boolean)
    }
}

export class WhereLike extends WhereExpression {
    constructor(column: string, value: SqlValue, boolean: BooleanOperator, not = false) {
        super(column, new SqlExpression(`${not ? 'NOT ' : ''}LIKE ?`, [value]), boolean)
    }
}

export class WhereIn extends WhereExpression {
    constructor(column: string, values: WhereValue[], boolean: BooleanOperator, not = false) {
        const value = values.map(() => '?').join(', ')
        if (values.length) {
            super(column, new SqlExpression(`${not ? 'NOT ' : ''}IN (${value})`, values), boolean)
        } else {
            // Nothing is in an empty list, and everything is outside it
            super('', new SqlExpression(not ? '1 = 1' : '1 = 0', values), boolean)
        }
    }
}

export class WhereNull extends WhereExpression {
    constructor(column: string, boolean: BooleanOperator, not = false) {
        super(column, new SqlExpression(`IS ${not ? 'NOT ' : ''}NULL`), boolean)
    }
}

export class WhereSubSelect extends WhereExpression {
    constructor(column: string, operator: Operator, public query: Query, boolean: BooleanOperator) {
        super(column, new SqlExpression(`${checkOperator(operator)} (${query.toSQL()})`, query.getBindings()), boolean)
    }
}

// tslint:disable-next-line:no-any
export type RelationsTreeQuery = (query: EntityQuery<any>) => void

export interface RelationsTree {
    [key: string]: RelationsTree | RelationsTreeQuery
}
