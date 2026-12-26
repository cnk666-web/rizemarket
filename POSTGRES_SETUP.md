# Kendi Sunucunuzda PostgreSQL Kurulumu

Proje artık `DATABASE_URL` ortam değişkeni tanımlandığında tüm veritabanı işlemlerini otomatik olarak kendi sunucunuzdaki **PostgreSQL** veritabanına (`/api/db/*`) yönlendirir. `DATABASE_URL` tanımlı değilse geliştirme önizlemesinde mevcut Firebase Firestore bağlantısını kullanmaya devam eder.

## 1. PostgreSQL Başlatma

### Docker ile (önerilen)
`.env` dosyanıza şu satırları ekleyin:

```env
POSTGRES_DB=rizeden
POSTGRES_USER=rizeden
POSTGRES_PASSWORD=GUCLU_BIR_SIFRE
DATABASE_URL=postgresql://rizeden:GUCLU_BIR_SIFRE@127.0.0.1:5432/rizeden
PGSSL=false
ADMIN_EMAIL=cnk666@gmail.com
```

Ardından PostgreSQL'i başlatın:

```bash
docker compose -f docker-compose.postgres.yml up -d
```

### Mevcut PostgreSQL sunucusu kullanıyorsanız
Boş bir veritabanı oluşturun ve `.env` içine kendi `DATABASE_URL` bağlantınızı yazın. Uygulama başlarken `src/db/schema.sql` şemasını otomatik olarak oluşturur (dilerseniz `psql "$DATABASE_URL" -f src/db/schema.sql` ile de çalıştırabilirsiniz).

## 2. Bağımlılıkları Kurma ve Veri Aktarma

```bash
npm install
npm run db:migrate
```

`npm run db:migrate` komutu Firestore'daki herkese açık koleksiyonları (`products`, `categories`, `storeSettings`, `storePages`, `productStats`) kendi PostgreSQL veritabanınıza aktarır. Özel bir JSON yedeğiniz varsa:

```bash
npm run db:migrate -- --file yedek.json
```

## 3. Uygulamayı Başlatma

```bash
npm run build
NODE_ENV=production npm start
```

Kontrol etmek için sunucunuzda `http://SUNUCU_ADRESI:3000/api/db/health` adresini açın; aşağıdaki yanıtı görmelisiniz:

```json
{ "mode": "postgres", "configured": true, "connected": true }
```

> **Not:** `uploads/products` klasörü sunucunuzdaki kalıcı diskte saklanır. PostgreSQL'e geçtiğinizde ürün görselleri ekleme/güncelleme işlemleri artık Firestore kural hatalarına (`permission-denied`) takılmaz.

> **Yedekleme:** Düzenli yedek için `pg_dump "$DATABASE_URL" > backup.sql` komutunu cron job olarak ekleyebilirsiniz.
