import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { createClient } from '@supabase/supabase-js';
import { AppModule } from '../src/app.module';

describe('OPTEX API (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('GET /api/health', () => {
    it('returns 200 with status ok', () => {
      return request(app.getHttpServer())
        .get('/api/health')
        .expect(200)
        .expect((res) => {
          expect(res.body.status).toBe('ok');
        });
    });
  });

  // Paths corrected from /api/catalog/* to /api/*: CatalogModule mounts
  // @Controller('products') and @Controller('categories'), with no `catalog`
  // segment. The spec had asserted the wrong routes since it was written — it
  // never ran, because ts-jest could not resolve its tsconfig.
  describe('GET /api/products', () => {
    it('returns paginated product list', () => {
      return request(app.getHttpServer())
        .get('/api/products')
        .expect(200)
        .expect((res) => {
          expect(res.body).toHaveProperty('items');
          expect(res.body).toHaveProperty('total');
          expect(Array.isArray(res.body.items)).toBe(true);
        });
    });
  });

  describe('GET /api/categories', () => {
    it('returns array of categories', () => {
      return request(app.getHttpServer())
        .get('/api/categories')
        .expect(200)
        .expect((res) => {
          expect(Array.isArray(res.body)).toBe(true);
        });
    });

    it('inUse=true leaves out a category with no active product', async () => {
      const db = createClient(
        process.env.SUPABASE_URL as string,
        process.env.SUPABASE_SERVICE_ROLE_KEY as string,
        { auth: { persistSession: false } },
      );
      const slug = `e2e-empty-category-${Date.now()}`;
      const { data: cat, error } = await db
        .from('categories')
        .insert({ slug, name: 'E2E Empty Category', sort_order: 999 })
        .select('id')
        .single();
      if (error) throw error;
      try {
        const all = await request(app.getHttpServer()).get('/api/categories').expect(200);
        const inUse = await request(app.getHttpServer())
          .get('/api/categories?inUse=true')
          .expect(200);
        const slugs = (rows: Array<{ slug: string }>) => rows.map((c) => c.slug);
        expect(slugs(all.body)).toContain(slug);
        expect(slugs(inUse.body)).not.toContain(slug);
        // Embedded products never leak into the response.
        expect(inUse.body.every((c: Record<string, unknown>) => !('products' in c))).toBe(true);
        expect(slugs(inUse.body).every((s: string) => slugs(all.body).includes(s))).toBe(true);
      } finally {
        await db.from('categories').delete().eq('id', cat.id);
      }
    });
  });

  describe('GET /api/branches', () => {
    it('returns array of branches', () => {
      return request(app.getHttpServer())
        .get('/api/branches')
        .expect(200)
        .expect((res) => {
          expect(Array.isArray(res.body)).toBe(true);
        });
    });
  });

  describe('POST /api/auth routes require apikey', () => {
    it('GET /api/auth/me returns 401 without token', () => {
      return request(app.getHttpServer()).get('/api/auth/me').expect(401);
    });
  });
});
