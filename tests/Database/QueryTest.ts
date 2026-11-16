import { expect } from 'chai'
import { suite, test } from '@testdeck/mocha'
import { Connection, Query } from '../../Database'
import { anyOfClass, instance, mock, when } from 'ts-mockito'
import { SqliteDriver } from '@Typetron/Database/Drivers'
import { expectQuery, trimSQL } from '@Typetron/tests/Database/utils'

@suite
class QueryTest {
    connection: Connection
    private query: Query<User>

    before() {
        this.connection = mock(Connection)
        Query.connection = instance(this.connection)
        Query.connection.driver = new SqliteDriver(':memory:')
        when(this.connection.get(anyOfClass(Query))).thenCall((query: Query) => {
            return query.toSQL()
        })
        this.query = new Query()
    }

    async expect() {
        return expect(trimSQL(await this.query.toSQL()))
    }

    expectBindings() {
        return expect(this.query.getBindings())
    }

    @test
    async selectsEverything() {
        expectQuery(Query.table('users')).toEqual('SELECT * FROM users')
    }

    @test
    async selectSpecificColumns() {
        expectQuery(
            Query.table('users').select('name', 'email')
        ).toEqual(
            'SELECT name, email FROM users'
        )
    }

    @test
    async addColumns() {
        expectQuery(
            Query.table('users').addSelect('name', 'email')
        ).toEqual(
            'SELECT name, email FROM users'
        )
    }

    @test
    async selectDistinct() {
        expectQuery(
            Query.table('users').distinct().select('name', 'email')
        ).toEqual(
            'SELECT DISTINCT name, email FROM users'
        )
    }

    @test
    async first() {
        when(this.connection.first(anyOfClass(Query))).thenResolve({name: 'John'})
        const user = await this.query.table('users').first('name');

        (await this.expect()).to.equal(
            'SELECT name FROM users'
        )
        expect(user).to.deep.equal({name: 'John'})
    }

    @test
    async where() {
        const query = Query.table('users').where('name', '=', 'John')

        expectQuery(
            query
        ).toEqual(
            'SELECT * FROM users WHERE name = ?'
        )

        expect(
            query.getBindings()
        ).to.deep.equal(
            ['John']
        )
    }

    @test
    async whereWithDate() {
        const date = new Date('2026-01-01T00:00:00Z')
        const query = Query.table('users').where('createdAt', '<=', date)

        expectQuery(query).toEqual('SELECT * FROM users WHERE createdAt <= ?')
        expect(query.getBindings()).to.deep.equal([date])
    }

    @test
    async whereWithNull() {
        expectQuery(Query.table('users').where('deletedAt', null as unknown as string))
            .toEqual('SELECT * FROM users WHERE deletedAt IS NULL')
        expectQuery(Query.table('users').where('deletedAt', '!=', null as unknown as string))
            .toEqual('SELECT * FROM users WHERE deletedAt IS NOT NULL')
        expect(() => Query.table('users').where('deletedAt', '<=', null as unknown as string)).to.throw(/whereNull/)
    }

    @test
    async whereRejectsUndefinedValues() {
        expect(() => Query.table('users').where('age', '!=', undefined)).to.throw(/undefined value/)
        expect(() => Query.table('users').where('age', undefined)).to.throw(/undefined value/)
        expect(() => Query.table('users').orWhere('age', '<=', undefined)).to.throw(/undefined value/)
    }

    @test
    async whereRejectsUnknownOperatorsAndDirections() {
        expect(() => Query.table('users').where('id', '= 1 OR 1=1 --' as never, 5)).to.throw(/Unsupported SQL operator/)
        expect(() => Query.table('users').orderBy('id', 'ASC; DROP TABLE users' as never)).to.throw(/sort direction/)
        expect(() => Query.table('users').join('pets', 'pets.userId', '= 1 OR 1=1' as never, 'users.id').toSQL())
            .to.throw(/Unsupported SQL operator/)
    }

    @test
    async namesCannotCloseTheirQuotes() {
        expect(Query.table('users').orderBy('`id` ; DROP TABLE users; --').toSQL())
            .to.equal('SELECT * FROM `users` ORDER BY ```id`` ; DROP TABLE users; --` ASC')
    }

    @test
    async whereGroups() {
        const query = Query.table('users')
            .where('name', 'John')
            .where(group => group.where('age', 21).orWhere('role', 'Admin'))

        expectQuery(query).toEqual('SELECT * FROM users WHERE name = ? AND (age = ? OR role = ?)')
        expect(query.getBindings()).to.deep.equal(['John', 21, 'Admin'])
    }

    @test
    async scopedWheresCannotBeWidenedByOr() {
        const query = Query.table('projects').where('userId', 1).scopeWheres().where('name', 'a').orWhere('public', 1)

        expectQuery(query).toEqual('SELECT * FROM projects WHERE (userId = ?) AND (name = ? OR public = ?)')
        expect(query.getBindings()).to.deep.equal([1, 'a', 1])
    }

    @test
    async emptyNotInMatchesEverything() {
        expectQuery(Query.table('users').whereNotIn('id', []).where('age', 1)).toEqual('SELECT * FROM users WHERE 1 = 1 AND age = ?')
        expectQuery(Query.table('users').whereIn('id', [])).toEqual('SELECT * FROM users WHERE 1 = 0')
    }

    @test
    async insertKeepsEveryRowInTheSameColumnOrder() {
        const query = Query.table('users')
        Reflect.set(query, 'statementType', Query.connection.driver.statements.insert)
        Reflect.get(query, 'components').insert = [{a: 1, b: 2}, {b: 3, a: 4}, {a: 5}]

        expectQuery(query).toEqual('INSERT INTO users (a, b) VALUES (?, ?), (?, ?), (?, ?)')
        expect(query.getBindings()).to.deep.equal([1, 2, 4, 3, 5, null])
    }

    @test
    async whereRejectsOtherObjects() {
        expect(() => Query.table('users').where('age', [18, 25] as unknown as number)).to.throw(/whereIn/)
        expect(() => Query.table('users').where('profile', {a: 1} as unknown as string)).to.throw(/unsupported object/)
    }

    @test
    async whereWithDefaultOperator() {
        const query = Query.table('users').where('name', 'John')

        expectQuery(
            query
        ).toEqual(
            'SELECT * FROM users WHERE name = ?'
        )
        expect(
            query.getBindings()
        ).to.deep.equal(
            ['John']
        )
    }

    // @test
    // async whereWithObject() {
    //     Query.table('users').where({name: 'John', age: 21});
    //
    //     (await this.expectSql()).to.equal('SELECT * FROM users WHERE name = ? AND age = ?');
    //     this.expectBindings().to.deep.equal(['John', 21]);
    // }

    // @test
    // async whereWithArray() {
    //     Query.table('users').where([
    //         ['name', '=', 'John'],
    //         ['age', '=', 21]
    //     ]);
    //
    //     (await this.expectSql()).to.equal('SELECT * FROM users WHERE name = ? AND age = ?');
    //     this.expectBindings().to.deep.equal(['John', 21]);
    // }

    @test
    async whereOrOperator() {
        this.query.table('users').where('name', 'John').orWhere('age', 21);

        (await this.expect()).to.equal(
            'SELECT * FROM users WHERE name = ? OR age = ?'
        )
        this.expectBindings().to.deep.equal(['John', 21])
    }

    @test
    async whereBetween() {
        this.query.table('users').whereBetween('age', [18, 25]);

        (await this.expect()).to.equal(
            'SELECT * FROM users WHERE age BETWEEN ? AND ?'
        )
        this.expectBindings().to.deep.equal([18, 25])
    }

    @test
    async whereNotBetween() {
        this.query.table('users').whereNotBetween('age', [18, 25]);

        (await this.expect()).to.equal(
            'SELECT * FROM users WHERE age NOT BETWEEN ? AND ?'
        )
        this.expectBindings().to.deep.equal([18, 25])
    }

    @test
    async orWhereBetween() {
        this.query.table('users').where('name', 'John').orWhereBetween('age', [18, 25]);

        (await this.expect()).to.equal(
            'SELECT * FROM users WHERE name = ? OR age BETWEEN ? AND ?'
        )
        this.expectBindings().to.deep.equal(['John', 18, 25])
    }

    @test
    async orWhereNotBetween() {
        this.query.table('users').where('name', 'John').orWhereNotBetween('age', [18, 25]);

        (await this.expect()).to.equal(
            'SELECT * FROM users WHERE name = ? OR age NOT BETWEEN ? AND ?'
        )
        this.expectBindings().to.deep.equal(['John', 18, 25])
    }

    @test
    async whereIn() {
        this.query.table('users').whereIn('age', [18, 25]);

        (await this.expect()).to.equal(
            'SELECT * FROM users WHERE age IN (?, ?)'
        )
        this.expectBindings().to.deep.equal([18, 25])
    }

    @test
    async whereNotIn() {
        this.query.table('users').whereNotIn('age', [18, 25]);

        (await this.expect()).to.equal(
            'SELECT * FROM users WHERE age NOT IN (?, ?)'
        )
        this.expectBindings().to.deep.equal([18, 25])
    }

    @test
    async orWhereIn() {
        this.query.table('users').where('name', 'John').orWhereIn('age', [18, 25]);

        (await this.expect()).to.equal(
            'SELECT * FROM users WHERE name = ? OR age IN (?, ?)'
        )
        this.expectBindings().to.deep.equal(['John', 18, 25])
    }

    @test
    async orWhereNotIn() {
        this.query.table('users').where('name', 'John').orWhereNotIn('age', [18, 25]);

        (await this.expect()).to.equal(
            'SELECT * FROM users WHERE name = ? OR age NOT IN (?, ?)'
        )
        this.expectBindings().to.deep.equal(['John', 18, 25])
    }

    @test
    async whereNull() {
        this.query.table('users').whereNull('age');

        (await this.expect()).to.equal(
            'SELECT * FROM users WHERE age IS NULL'
        )
        this.expectBindings().to.deep.equal([])
    }

    @test
    async andWhereNull() {
        this.query.table('users').andWhereNull('age');

        (await this.expect()).to.equal(
            'SELECT * FROM users WHERE age IS NULL'
        )
        this.expectBindings().to.deep.equal([])
    }

    @test
    async whereNotNull() {
        this.query.table('users').whereNotNull('age');

        (await this.expect()).to.equal(
            'SELECT * FROM users WHERE age IS NOT NULL'
        )
        this.expectBindings().to.deep.equal([])
    }

    @test
    async andWhereNotNull() {
        this.query.table('users').andWhereNotNull('age');

        (await this.expect()).to.equal(
            'SELECT * FROM users WHERE age IS NOT NULL'
        )
        this.expectBindings().to.deep.equal([])
    }

    @test
    async orWhereNull() {
        this.query.table('users').where('name', 'John').orWhereNull('age');

        (await this.expect()).to.equal(
            'SELECT * FROM users WHERE name = ? OR age IS NULL'
        )
        this.expectBindings().to.deep.equal(['John'])
    }

    @test
    async orWhereNotNull() {
        this.query.table('users').where('name', 'John').orWhereNotNull('age');

        (await this.expect()).to.equal(
            'SELECT * FROM users WHERE name = ? OR age IS NOT NULL'
        )
        this.expectBindings().to.deep.equal(['John'])
    }

    @test
    async orWhereLike() {
        this.query.table('users').where('age', 18).orWhereLike('name', '%John');

        (await this.expect()).to.equal(
            'SELECT * FROM users WHERE age = ? OR name LIKE ?'
        )
        this.expectBindings().to.deep.equal([18, '%John'])
    }

    @test
    async orWhereNotLike() {
        this.query.table('users').where('age', 18).orWhereNotLike('name', '%John');

        (await this.expect()).to.equal(
            'SELECT * FROM users WHERE age = ? OR name NOT LIKE ?'
        )
        this.expectBindings().to.deep.equal([18, '%John'])
    }

    @test
    async andWhereIn() {
        this.query.table('users').where('age', 18).andWhereIn('name', ['John', 'Doe']);

        (await this.expect()).to.equal(
            'SELECT * FROM users WHERE age = ? AND name IN (?, ?)'
        )
        this.expectBindings().to.deep.equal([18, 'John', 'Doe'])
    }

    @test
    async andWhereNotIn() {
        this.query.table('users').where('age', 18).andWhereNotIn('name', ['John', 'Doe']);

        (await this.expect()).to.equal(
            'SELECT * FROM users WHERE age = ? AND name NOT IN (?, ?)'
        )
        this.expectBindings().to.deep.equal([18, 'John', 'Doe'])
    }

    @test
    async whereLike() {
        this.query.table('users').whereLike('name', '%John');

        (await this.expect()).to.equal(
            'SELECT * FROM users WHERE name LIKE ?'
        )
        this.expectBindings().to.deep.equal(['%John'])
    }

    @test
    async andWhere() {
        this.query.table('users').where('name', 'John').andWhere('age', 18);

        (await this.expect()).to.equal(
            'SELECT * FROM users WHERE name = ? AND age = ?'
        )
        this.expectBindings().to.deep.equal(['John', 18])
    }

    // @test
    // async whereParameterGrouping() {
    //     this.query.table('users')
    //         .where('name', 'John')
    //         .where(query => query.where('age', 21).orWhere('role', 'Admin'));
    //
    //     (await this.expectSql()).to.equal('SELECT * FROM users WHERE name = ? and (age = ? or role = ?)');
    //     this.expectBindings().to.deep.equal(['john', 21, 'Admin']);
    // }

    @test
    async orderBys() {
        expectQuery(Query.table('users').orderBy('age')).toEqual('SELECT * FROM users ORDER BY age ASC')
        expectQuery(Query.table('users').orderBy('age', 'DESC')).toEqual('SELECT * FROM users ORDER BY age DESC')
        expectQuery(Query.table('users').orderBy([['age', 'DESC'], ['email', 'ASC']]))
            .toEqual('SELECT * FROM users ORDER BY age DESC, email ASC')
        expectQuery(Query.table('users').orderBy('updatedAt', 'DESC').orderBy('id', 'DESC'))
            .toEqual('SELECT * FROM users ORDER BY updatedAt DESC, id DESC')
    }

    @test
    async groupBy() {
        this.query.table('users').groupBy('name');
        (await this.expect()).to.equal(
            'SELECT * FROM users GROUP BY name'
        )

        this.query.table('users').groupBy('city', 'country');
        (await this.expect()).to.equal(
            'SELECT * FROM users GROUP BY city, country'
        )
    }

    @test
    async aggregateSelectCount() {
        const query = await this.query.table('users').selectCount().get() as unknown as string
        expectQuery(query).toEqual('SELECT COUNT(*) as aggregate FROM users')
    }

    @test
    async aggregateCount() {
        let sql = ''
        when(this.connection.first(anyOfClass(Query))).thenCall((query: Query) => {
            sql = trimSQL(query.toSQL())
            return {aggregate: '3'}
        })

        expect(await this.query.table('users').count()).to.equal(3)
        expect(sql).to.equal('SELECT COUNT(*) as aggregate FROM users')
    }

    @test
    async countLeavesTheQueryUnchanged() {
        let sql = ''
        when(this.connection.first(anyOfClass(Query))).thenCall((query: Query) => {
            sql = trimSQL(query.toSQL())
            return {aggregate: 1}
        })
        const query = Query.table('users').select('name').where('age', '>', 18).orderBy('name').limit(10)

        await query.count()

        expect(sql).to.equal('SELECT COUNT(*) as aggregate FROM users WHERE age > ?')
        expectQuery(query).toEqual('SELECT name FROM users WHERE age > ? ORDER BY name ASC LIMIT 10')
    }

    @test
    async aggregateMax() {
        const query = await this.query.table('users').max('age') as unknown as string
        expectQuery(query).toEqual('SELECT MAX(age) as aggregate FROM users')
    }

    @test
    async limit() {
        const query = await this.query.table('users').limit(10, 20).get() as unknown as string
        expectQuery(
            query
        ).toEqual(
            'SELECT * FROM users LIMIT 10, 20'
        )
    }

    //
    // @test
    // async aggregateMax() {
    //     this.query.table('users').max('age');
    //     (await this.expectSql()).to.equal('SELECT MAX(age) as aggregate FROM users');
    // }

    @test
    async defaultJoin() {
        this.query.table('users').join('pets', 'pets.user_id', '=', 'users.id');
        (await this.expect()).to.equal(
            'SELECT * FROM users INNER JOIN pets ON pets.user_id = users.id'
        )

        // this.new.query.table('users')
        // .join('pets', 'pets.user_id', '=', 'users.id')
        // .leftJoin('pet_types', 'pet_types.id', '=', 'pets.type_id');
        // (await this.expectSql()).to
        // .equal('SELECT * FROM users INNER JOIN pets ON pets.user_id = users.id LEFT JOIN pet_types ON pet_types.id = pets.type_id');
    }

    @test
    async innerJoin() {
        this.query.table('users').innerJoin('pets', 'pets.user_id', '=', 'users.id');
        (await this.expect()).to.equal(
            'SELECT * FROM users INNER JOIN pets ON pets.user_id = users.id'
        )
    }

    @test
    async leftJoin() {
        this.query.table('users').leftJoin('pets', 'pets.user_id', '=', 'users.id');
        (await this.expect()).to.equal(
            'SELECT * FROM users LEFT JOIN pets ON pets.user_id = users.id'
        )
    }

    @test
    async rightJoin() {
        this.query.table('users').rightJoin('pets', 'pets.user_id', '=', 'users.id');
        (await this.expect()).to.equal(
            'SELECT * FROM users RIGHT JOIN pets ON pets.user_id = users.id'
        )
    }

    @test
    async insertOneRow() {
        this.query.table('users').insert({
            name: 'John',
            email: 'john@example.com'
        });
        (await this.expect()).to.equal(
            'INSERT INTO users (name, email) VALUES (?, ?)'
        )
        this.expectBindings().to.deep.equal(['John', 'john@example.com'])
    }

    @test
    async insertManyRow() {
        this.query.table('users').insert([
            {
                name: 'John',
                email: 'john@example.com'
            },
            {
                name: 'Chris',
                email: 'chris@example.com'
            }
        ]);
        (await this.expect()).to.equal(
            'INSERT INTO users (name, email) VALUES (?, ?), (?, ?)'
        )
        this.expectBindings().to.deep.equal(['John', 'john@example.com', 'Chris', 'chris@example.com'])
    }

    @test
    async delete() {
        this.query.table('users').allRows().delete();

        (await this.expect()).to.equal(
            'DELETE FROM users'
        )
    }

    @test
    async deleteAndUpdateRefuseToRunWithoutConditions() {
        // The connection is mocked here, so the SQL is built explicitly
        const deleted = Query.table('users')
        await deleted.delete()
        const updated = Query.table('users')
        await updated.update('name', 'John')

        expect(() => deleted.toSQL()).to.throw(/DELETE on 'users' has no conditions/)
        expect(() => updated.toSQL()).to.throw(/UPDATE on 'users' has no conditions/)
        expect(() => Query.table('users').whereIn('id', [1]).toSQL()).not.to.throw()
    }

    @test
    async deletesWithCondition() {
        this.query.table('users').where('name', 'John').delete();

        (await this.expect()).to.equal(
            'DELETE FROM users WHERE name = ?'
        )
        this.expectBindings().to.deep.equal(['John'])
    }

    @test
    async update() {
        this.query.table('users').allRows().update('name', 'John');

        (await this.expect()).to.equal(
            'UPDATE users SET name = ?'
        )
        this.expectBindings().to.deep.equal(['John'])
    }

    @test
    async updateMultipleColumns() {
        this.query.table('users').allRows().update({
            name: 'John',
            age: 21,
        });

        (await this.expect()).to.equal(
            'UPDATE users SET name = ?, age = ?'
        )
        this.expectBindings().to.deep.equal(['John', 21])
    }

    @test
    async updateWithCondition() {
        this.query.table('users').where('name', 'John').update('name', 'Doe');
        (await this.expect()).to.equal(
            'UPDATE users SET name = ? WHERE name = ?'
        )
        this.expectBindings().to.deep.equal(['Doe', 'John'])
    }

    @test
    async subSelectWhereWithFunction() {
        const query = Query.table('users').where('id', q => {
            q.select('userId').from('roles').where('id', 1)
        })
        expect(trimSQL(query.toSQL())).to.equal('SELECT * FROM users WHERE id = (SELECT userId FROM roles WHERE id = ?)')
        expect(query.getBindings()).to.deep.equal([1])
    }

    @test
    async subSelectWhereWithDirectQuery() {
        const query = Query.table('users').where('id', new Query().select('userId').from('roles').where('id', 1))
        expect(trimSQL(query.toSQL())).to.equal('SELECT * FROM users WHERE id = (SELECT userId FROM roles WHERE id = ?)')
        expect(query.getBindings()).to.deep.equal([1])
    }

    @test
    async subSelectWhereInWithFunction() {
        const query = Query.table('users').whereIn('id', q => {
            q.select('userId').from('roles').where('id', 1)
        })
        expect(trimSQL(query.toSQL())).to.equal('SELECT * FROM users WHERE id IN (SELECT userId FROM roles WHERE id = ?)')
        expect(query.getBindings()).to.deep.equal([1])
    }

    @test
    async subSelectWhereInWithDirectQuery() {
        const query = Query.table('users').whereIn('id', new Query().select('userId').from('roles').where('id', 1))
        expect(trimSQL(query.toSQL())).to.equal('SELECT * FROM users WHERE id IN (SELECT userId FROM roles WHERE id = ?)')
        expect(query.getBindings()).to.deep.equal([1])
    }
}

interface User {
    id: number;
    age: number;
    email: string;
    name: string;
    dateOfBirth: Date;
}
