# Kendi Sunucunuzda PostgreSQL Kurulumu (Firebase'siz)

Bu proje artık **Firebase Auth ve Firestore bağımlılığı olmadan**, tamamen kendi sunucunuzdaki **PostgreSQL** veritabanı ve sunucu taraflı oturum doğrulamasıyla çalışır.

## 1. Ortam Değişkenleri (`.env`)

`.env.example` dosyasını `.env` olarak kopyalayıp sunucunuza göre doldurun:

```env
GEMINI_API_KEY=sizin-gemini-api-anahtariniz
DATABASE_URL=postgresql://rizeden:GUCLU_BIR_SIFRE@127.0.0.1:5432/rizeden
PGSSL=false
ADMIN_EMAIL=sizin-epostaniz@alanadi.com
ADMIN_PASSWORD=guclu-yonetici-sifreniz
DB_STRICT_POSTGRES=true
```

- `GEMINI_API_KEY` kendi sunucunuzda otomatik gelmez; Google AI Studio (`aistudio.google.com/apikey`) anahtarınızı `.env` dosyasına tırnaksız yazmalısınız. Google Cloud Console'da anahtar kısıtlaması açıksa `"Gemini API"` yerine **"Generative Language API"** seçili olmalıdır.
- `ADMIN_PASSWORD` boş bırakılırsa, giriş ekranında tek seferlik **İlk Yönetici Kurulumu** formu açılır; şifreniz PostgreSQL'de `scrypt` ile özetlenerek saklanır ve kurulum otomatik olarak kilitlenir.
- `ADMIN_PASSWORD` doldurulursa, `ADMIN_EMAIL` ile doğrudan bu şifreyle yönetici girişi yapılır ve her zaman önceliklidir.

## 2. PostgreSQL'i Başlatma

### Docker Compose ile (önerilen)
```bash
POSTGRES_PASSWORD=GUCLU_BIR_SIFRE docker compose -f docker-compose.postgres.yml up -d
```

### Mevcut PostgreSQL ile
Boş bir veritabanı oluşturup `.env` içine `DATABASE_URL` adresinizi yazın. Uygulama başlarken `src/db/schema.sql` (`app_documents`, `app_users`, `app_sessions`) şemasını otomatik olarak oluşturur.

## 3. Eski Veri Aktarımı (İsteğe Bağlı)

```bash
npm run db:migrate
# veya bir JSON yedeğinden:
npm run db:migrate -- --file yedek.json
```

## 4. Uygulamayı Derleme ve Çalıştırma

```bash
npm install
npm run build
NODE_ENV=production npm start
```

## 5. Sağlık Kontrolü

`http://SUNUCU_ADRESI:3000/api/db/health` adresinde aşağıdaki yanıtı görmelisiniz:

```json
{ "mode": "postgres", "configured": true, "connected": true, "strict": true }
```

> **Not:** Yerel geliştirme önizlemesinde PostgreSQL erişilemezse uygulama otomatik olarak geçici bellek içi modda (`mode: "local"`) açılır; üretim modunda (`NODE_ENV=production` veya `DB_STRICT_POSTGRES=true`) ise yalnızca PostgreSQL kullanılır.
