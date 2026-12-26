import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { verifyTestDatabase } from '../src/database/database-safety';
import { Database, DRIZZLE } from '../src/database/database.module';
import { seedUsers } from '../src/database/seed-users';

export const password = () => process.env.SEED_PASSWORD as string;

export async function createApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  configureApp(app);
  await app.listen(0);
  return app;
}

export const database = (app: INestApplication) => app.get<Database>(DRIZZLE);

// Checks the connection that is about to delete data.
export const assertTestDatabase = (db: Database) =>
  verifyTestDatabase((text) => db.execute(sql.raw(text)), process.env);

export async function resetDatabase(app: INestApplication) {
  const db = database(app);
  await assertTestDatabase(db);
  await db.execute(sql`TRUNCATE service_requests, users`);
  await seedUsers(db, password(), 4);
}

export const http = (app: INestApplication) => request(app.getHttpServer());

export async function actor(app: INestApplication, email: string) {
  const res = await http(app).post('/auth/login').send({ email, password: password() }).expect(200);
  const auth = { Authorization: `Bearer ${res.body.accessToken}` };

  return {
    id: res.body.user.id as string,
    get: (path: string) => http(app).get(path).set(auth),
    post: (path: string) => http(app).post(path).set(auth),
    patch: (path: string) => http(app).patch(path).set(auth),
  };
}
export type Actor = Awaited<ReturnType<typeof actor>>;

export async function availableProvider(app: INestApplication, email: string) {
  const provider = await actor(app, email);
  await provider.patch('/providers/me/availability').send({ isAvailable: true }).expect(200);
  return provider;
}

export const trip = {
  pickup: { lat: 17.3297, lng: 76.8343 },
  destination: { lat: 17.385, lng: 78.4867 },
};

export async function createRequest(customer: Actor): Promise<string> {
  const res = await customer.post('/requests').send(trip).expect(201);
  return res.body.id;
}
