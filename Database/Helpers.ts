/**
 * Quotes identifiers with backticks. Dotted names are quoted per part and already quoted parts are kept,
 * so `wrap('users.id')` gives `users`.`id`. Drivers that quote differently translate backticks themselves.
 */
export function wrap(strings: string | string[]) {
    if (typeof strings === 'string') {
        strings = [strings]
    }
    return strings.map(column => column.split('.').map(wrapPart).join('.')).join(', ')
}

function wrapPart(part: string) {
    if (!part || part === '*' || /^`[^`]*`$/.test(part)) {
        return part
    }
    // A backtick inside a name is doubled, so the name can never close its quotes early
    return '`' + part.replace(/`/g, '``') + '`'
}

const operators = new Set(['=', '<', '<=', '>', '>=', '!=', '<>', 'IS', 'IS NOT', 'IN', 'NOT IN', 'LIKE', 'NOT LIKE'])

export function isOperator(value: unknown): boolean {
    return typeof value === 'string' && operators.has(value.trim().toUpperCase())
}

/** Operators are written into the SQL as they are, so only known ones are accepted */
export function checkOperator(operator: unknown): string {
    const normalized = String(operator).trim().toUpperCase()
    if (!operators.has(normalized)) {
        throw new Error(`Unsupported SQL operator '${String(operator)}'`)
    }
    return normalized
}

/** Sort directions are written into the SQL as they are, so only ASC and DESC are accepted */
export function checkDirection(direction: unknown): 'ASC' | 'DESC' {
    const normalized = String(direction).trim().toUpperCase()
    if (normalized !== 'ASC' && normalized !== 'DESC') {
        throw new Error(`Unsupported sort direction '${String(direction)}'`)
    }
    return normalized
}
