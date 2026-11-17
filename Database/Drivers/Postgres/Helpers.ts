/**
 * Translates the shared SQL dialect to Postgres: backtick identifiers become double-quoted
 * and `?` placeholders become `$1`, `$2`, ... Quoted literals and identifiers are left untouched.
 */
export function toPostgresSQL(sql: string) {
    let placeholder = 0
    let quote: string | undefined
    let result = ''

    for (let index = 0; index < sql.length; index++) {
        const char = sql[index]
        if (quote === '`') {
            // Inside a backtick identifier: a doubled backtick is a literal one, a double quote is doubled for Postgres
            if (char === '`' && sql[index + 1] === '`') {
                result += '`'
                index++
            } else if (char === '`') {
                quote = undefined
                result += '"'
            } else {
                result += char === '"' ? '""' : char
            }
        } else if (quote) {
            quote = char === quote ? undefined : quote
            result += char
        } else if (char === '\'' || char === '"') {
            quote = char
            result += char
        } else if (char === '`') {
            quote = '`'
            result += '"'
        } else if (char === '?') {
            result += '$' + ++placeholder
        } else {
            result += char
        }
    }

    return result
}
