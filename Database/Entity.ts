import { EntityProxyHandler } from './EntityProxyHandler'
import { EntityQuery } from './EntityQuery'
import { ChildObject, KeysOfType } from '../Support'
import { EntityMetadata, EntityMetadataKey, ID } from './Decorators'
import { EntityNotFoundError } from './EntityNotFoundError'
import { BelongsTo, BelongsToMany, HasMany, HasOne } from './Fields'
import { BooleanOperator, Direction, Operator, WhereFunction, WhereValue } from './Types'
import { DotNotationProperties, EntityConstructor, EntityKeys, EntityObject } from './index'
import { Query } from './Query'
import { List } from './List'

/** Compares a value about to be saved with the value read from the database (dates may come back as numbers) */
function sameValue(next: unknown, previous: unknown): boolean {
    const normalize = (value: unknown) => value instanceof Date ? value.getTime() : value ?? null
    const a = normalize(next)
    const b = normalize(previous)
    return a === b || (a !== null && b !== null && typeof a !== 'object' && typeof b !== 'object' && String(a) === String(b))
}

/** The database column of an entity property; a typo fails loudly instead of building a broken query */
function columnName(entity: EntityConstructor<Entity>, property: string): string {
    const field = {...entity.metadata.columns, ...entity.metadata.relationships}[property]
    if (!field) {
        throw new Error(`'${property}' is not a column or relation of entity '${entity.name}'`)
    }
    return field.column
}

export abstract class Entity {

    exists = false
    // tslint:disable-next-line:no-any
    original: Record<string, any> = {}

    constructor() {
        const entityProxyHandler = new EntityProxyHandler<this>()
        const proxy = new Proxy(this, entityProxyHandler)

        // Weird JS issues: "filling" an instance with data is not possible since the default values of child entities
        //  are assigned after the constructor of base class (this constructor exactly) is called.
        //  Calling "proxy.fill will update the instance but then the default values will overwrite them"
        // proxy.fill(this.original = data || {})

        return proxy
    }

    static get metadata(): EntityMetadata<Entity, Entity> {
        return Reflect.getMetadata(EntityMetadataKey, this.prototype) ?? new EntityMetadata<Entity, Entity>()
    }

    get metadata(): EntityMetadata<Entity, Entity> {
        return this.static.metadata
    }

    get static(): EntityConstructor<this> {
        return this.constructor as EntityConstructor<this>
    }

    static where<T extends Entity, K extends EntityKeys<T>>(
        this: EntityConstructor<T>,
        column: EntityKeys<T>,
        operator: Operator | Query | WhereValue | T[K],
        value?: Query | WhereValue | T[K],
        boolean?: BooleanOperator
    ): EntityQuery<T> {
        const columnMetadata = {column: columnName(this, column as string)}
        return this.newQuery().where(columnMetadata.column, operator, value, boolean)
    }

    static whereIn<T extends Entity, K extends EntityKeys<T>>(
        this: EntityConstructor<T>,
        column: EntityKeys<T>,
        value: Query | WhereValue[] | T[K][],
        boolean?: BooleanOperator
    ): EntityQuery<T> {
        const columnMetadata = {column: columnName(this, column as string)}
        return this.newQuery().whereIn(columnMetadata.column, value, boolean)
    }

    static whereNotIn<T extends Entity, K extends EntityKeys<T>>(
        this: EntityConstructor<T>,
        column: EntityKeys<T>,
        value: Query | WhereFunction | WhereValue[] | T[K][]
    ): EntityQuery<T> {
        const columnMetadata = {column: columnName(this, column as string)}
        return this.newQuery().whereNotIn(columnMetadata.column, value)
    }

    static whereLike<T extends Entity, K extends EntityKeys<T>>(
        this: EntityConstructor<T>,
        column: EntityKeys<T>,
        value?: WhereValue | T[K],
        boolean?: BooleanOperator
    ): EntityQuery<T> {
        const columnMetadata = {column: columnName(this, column as string)}
        return this.newQuery().whereLike(columnMetadata.column, value as WhereValue, boolean)
    }

    static async first<T extends Entity, K extends EntityKeys<T>>(
        this: EntityConstructor<T>,
        ...columns: EntityKeys<T>[]
    ): Promise<T | undefined> {
        return this.newQuery().first(...columns)
    }

    // static first2: <T extends Entity>(this: EntityConstructor<T>, ...params: Parameters<Query<T>['first']>) =>  Query<T>['first'];

    // tslint:disable-next-line:no-any
    static async firstOrNew<T extends Entity, K extends keyof Entity>(
        this: EntityConstructor<T>,
        properties: Partial<EntityObject<T>>,
        values?: Partial<EntityObject<T>>
    ): Promise<T> {
        return this.newQuery().firstOrNew(properties, values)
    }

    // tslint:disable-next-line:no-any
    static async firstOrCreate<T extends Entity, K extends keyof Entity>(
        this: EntityConstructor<T>,
        properties: Partial<EntityObject<T>>,
        values?: Partial<EntityObject<T>>
    ): Promise<T> {
        return (await this.firstOrNew(properties, values)).save()
    }

    static orderBy<T extends Entity, K extends EntityKeys<T>>(
        this: EntityConstructor<T>,
        column: EntityKeys<T>,
        direction?: Direction
    ): EntityQuery<T> {
        return this.newQuery().orderBy(column, direction)
    }

    static getTable<T extends Entity>(this: EntityConstructor<T>): string {
        return this.metadata.table || this.name // TODO make metadata.table un-optional
    }

    static new<T extends Entity, K extends keyof T>(
        this: EntityConstructor<T>,
        data: Partial<ChildObject<T, Entity>> | {},
        exists = false
    ): T {
        const instance = new (this as any)()
        instance.fill(instance.original = data)
        instance.exists = exists

        return instance
    }

    static create<T extends Entity>(this: EntityConstructor<T>, data?: ChildObject<T, Entity> | {}): Promise<T> {
        return this.new(data ?? {}).save()
    }

    static async insert<T extends Entity>(this: EntityConstructor<T>, data: (ChildObject<T, Entity> | {})[]): Promise<void> {
        const dataToSave = data.map(piece => {
            const instance = this.new(piece)
            return instance.getDataToSave(piece)
        })

        const query = this.newQuery()

        await query.insert(dataToSave)
    }

    static async get<T extends Entity>(this: EntityConstructor<T>, ...columns: EntityKeys<T> []): Promise<T[]> {
        return this.newQuery().get(...columns)
    }

    static with<T extends Entity>(
        this: EntityConstructor<T>,
        ...relations: (
            // tslint:disable-next-line:no-any
            KeysOfType<T, BelongsTo<any> | HasOne<any> | HasMany<any> | BelongsToMany<any>> | DotNotationProperties<T> |
            // tslint:disable-next-line:no-any max-line-length
            [KeysOfType<T, BelongsTo<any> | HasOne<any> | HasMany<any> | BelongsToMany<any>> | DotNotationProperties<T>, (Query: EntityQuery<any>) => void]
            )[]
    ) {
        return this.newQuery().with(...relations)
    }

    static withCount<T extends Entity, K extends KeysOfType<T, List<Entity>>>(
        this: EntityConstructor<T>,
        ...relations: (
            // tslint:disable-next-line:no-any
            KeysOfType<T, BelongsTo<any> | HasOne<any> | HasMany<any> | BelongsToMany<any>> | DotNotationProperties<T> |
            // tslint:disable-next-line:no-any max-line-length
            [KeysOfType<T, BelongsTo<any> | HasOne<any> | HasMany<any> | BelongsToMany<any>> | DotNotationProperties<T>, (Query: EntityQuery<any>) => void]
            )[]
    ) {
        return this.newQuery().withCount(...relations)
    }

    static async find<T extends Entity>(this: EntityConstructor<T>, id: string | number | ID): Promise<T | undefined> {
        return this.newQuery().where('id' as keyof T, id as number).first()
    }

    static async findOrFail<T extends Entity>(this: EntityConstructor<T>, id: string | number | ID): Promise<T> {
        const query = this.newQuery().where('id' as keyof T, id as number)
        const instance = await query.first()
        if (!instance || !Object.entries(instance).length) {
            throw new EntityNotFoundError(this, `No records found for entity '${this.name}' when querying with parameters [${query.getBindings().join(', ')}]`)
        }
        return instance
    }

    static getPrimaryKey<T extends Entity>(): EntityKeys<T> {
        return 'id' as EntityKeys<T>
    }

    static hydrate<T extends Entity>(modelType: EntityConstructor<T>, models: Partial<ChildObject<T, Entity>>[], exist = false) {
        return models.map(data => {
            return modelType.new(data, exist)
        })
    }

    static newQuery<T extends Entity>(this: EntityConstructor<T>): EntityQuery<T> {
        return (new EntityQuery(this)).table(this.getTable()) as EntityQuery<T>
    }

    getTable(): string {
        return this.static.getTable()
    }

    async load(
        ...relations: (
            // tslint:disable-next-line:no-any
            KeysOfType<this, BelongsTo<any> | HasOne<any> | HasMany<any> | BelongsToMany<any>> | DotNotationProperties<this> |
            // tslint:disable-next-line:no-any max-line-length
            [KeysOfType<this, BelongsTo<any> | HasOne<any> | HasMany<any> | BelongsToMany<any>> | DotNotationProperties<this>, (Query: EntityQuery<any>) => void]
            )[]
    ) {
        await this.newQuery().with(...relations).eagerLoadRelationships([this])

        return this
    }

    async loadCount<K extends KeysOfType<this, List<Entity>>>(
        ...relations: (
            // tslint:disable-next-line:no-any
            KeysOfType<this, BelongsTo<any> | HasOne<any> | HasMany<any> | BelongsToMany<any>> | DotNotationProperties<this> |
            // tslint:disable-next-line:no-any max-line-length
            [KeysOfType<this, BelongsTo<any> | HasOne<any> | HasMany<any> | BelongsToMany<any>> | DotNotationProperties<this>, (Query: EntityQuery<any>) => void]
            )[]
    ) {
        await this.newQuery().withCount<K>(...relations).eagerLoadRelationshipsCounts([this])

        return this
    }

    newQuery<T extends Entity>(this: T) {
        return this.static.newQuery()
    }

    static async delete<T extends Entity>(this: EntityConstructor<T>, ...ids: [ID, ...ID[]]) {
        await this.newQuery().whereIn(this.getPrimaryKey(), ids).delete()
    }

    private getDataToSave(data: ChildObject<this, Entity> | object) {
        this.fill(data)

        this.updateTimestamps()

        // tslint:disable-next-line:no-any
        const dataToSave: Record<string, any> = {}

        // TODO diff the values so we don't update every value from the entity
        Object.values({...this.metadata.columns, ...this.metadata.relationships}).forEach(field => {
            dataToSave[field.column] = field.value(this, field.property)
        })
        return dataToSave
    }


    fill(data: ChildObject<this, Entity> | object) {
        // TODO, check if we need to uncomment this
        // const relationships = this.metadata.relationships
        // Object.keys(relationships).forEach(key => {
        //     relationships[key].update(this)
        // })
        const fields = {...this.metadata.columns, ...this.metadata.relationships, ...this.metadata.inverseRelationships}
        Object.keys(data).forEach(key => {
            const field = fields[key]
            if (field) {
                field.set(this, data[key as keyof object])
            }
        })

        return this
    }

    async delete() {
        if (!this.exists) {
            return
        }

        await this.newQuery().where(this.getPrimaryKey(), this[this.getPrimaryKey()]).delete()
    }

    static async truncate<T extends Entity>(this: EntityConstructor<T>) {
        await this.newQuery().truncate()
    }

    async save(data: ChildObject<this, Entity> | object = {}): Promise<this> {
        const dataToSave = this.getDataToSave(data)

        const query = this.newQuery()

        if (this.exists) {
            delete dataToSave[this.getPrimaryKey() as string]
            // Only changed columns are written, so two saves of different fields don't undo each other
            const changes = Object.fromEntries(
                Object.entries(dataToSave).filter(([column, value]) => !sameValue(value, this.original[column]))
            )
            if (Object.keys(changes).length) {
                await query.where(this.getPrimaryKey(), this[this.getPrimaryKey()]).update(changes)
            }
            this.original = {...this.original, ...changes}
        } else {
            // A missing key is left to the database to generate; Postgres rejects an explicit NULL
            if (dataToSave[this.getPrimaryKey() as string] == null) {
                delete dataToSave[this.getPrimaryKey() as string]
            }
            const id = await query.insertOne(dataToSave)
            this.exists = true
            this.fill({id})
            this.original = {...dataToSave, [this.getPrimaryKey() as string]: id}
        }

        return this
    }

    getPrimaryKey<T extends Entity>(this: T): EntityKeys<T> {
        return this.static.getPrimaryKey()
    }

    getPrimaryKeyValue<T extends Entity>(this: T): ID {
        return this[this.static.getPrimaryKey()]
    }

    toJSON() {
        return Object.keys({...this.metadata.columns, ...this.metadata.allRelationships})
            .reduce((obj, key) => {
                if (Object.prototype.hasOwnProperty.call(this, key)) {
                    obj[key as keyof this] = this[key as keyof this]
                }
                return obj
            }, {} as { [K in keyof this]: this[K] })
    }

    private updateTimestamps() {
        const metadata = this.metadata
        const columnsToFill: Record<keyof this, unknown> = {} as Record<keyof this, unknown>

        const createdAtValue = metadata.createdAtColumn ? this[metadata.createdAtColumn as keyof this] as unknown as Date : undefined
        if (metadata.createdAtColumn && !createdAtValue) {
            columnsToFill[metadata.createdAtColumn as keyof this] = new Date()
        }

        const updatedAtValue = metadata.updatedAtColumn ? this[metadata.updatedAtColumn as keyof this] as unknown as Date : undefined
        if (metadata.updatedAtColumn &&
            (!updatedAtValue || updatedAtValue?.getTime() === new Date(this.original[metadata.updatedAtColumn]).getTime())
        ) {
            columnsToFill[metadata.updatedAtColumn as keyof this] = new Date()
        }

        this.fill(columnsToFill)
    }
}

// let handler = {
// 	set: (target, prop, value) => {
// 		console.log(target, prop, value);
// 		target[prop] = value;
// 		return true;
// 	},
// 	get: (target, prop) => {
// 		if(!(prop in Entity))
// 			return () => {return new Query};
// 		return target[prop];
// 	}
// };

// Object.setPrototypeOf(Entity, new Proxy({}, new EntityProxyHandler(Entity)));
