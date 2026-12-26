# Atölye Kura / rizemarket.net Güvenlik Spesifikasyonu (Payload-First TDD)

## 1. Veri Değişmezleri (Data Invariants)
- **Catalog Integrity**: Yalnızca `isAdmin()` yetkisine sahip doğrulanmış yöneticiler `/products/{productId}` ve `/categories/{categoryId}` koleksiyonlarında oluşturma, güncelleme veya silme yapabilir.
- **Order Ownership & PII Isolation (Split Collection)**: `/orders/{orderId}` teslimat adresi, telefon ve tam ad gibi kişisel verileri (PII) barındırır; yalnızca sipariş sahibi doğrulanmış üye (`userId == request.auth.uid`) veya `isAdmin()` tarafından okunabilir. Üyeliksiz (misafir) siparişler `userId == 'guest'`, `isGuest == true` ve benzersiz `trackingCode` ile atomik olarak oluşturulur; oluşturulduktan sonra misafir dahil hiç kimse (admin hariç) `/orders/{orderId}` PII belgesini okuyamaz.
- **PII-Free Tracking Projection**: `/orderTracking/{trackingCode}` yüksek entropili takip kodu (`^RZM-[A-Z0-9]{4}-[A-Z0-9]{4}$`) ile yalnızca tekil `get` okuma destekler (`allow list: if false`). Telefon, açık adres veya posta kodu içermez; yalnızca maskelenmiş alıcı etiketi (`recipientLabel`), şehir, sipariş durumu ve özet kalemler bulunur.
- **Atomic Order + Tracking + Line Items**: Bir sipariş oluşturulduğunda `/orders/{orderId}`, `/orderTracking/{trackingCode}` ve `/orders/{orderId}/items/{itemId}` belgeleri `existsAfter` / `getAfter` garantisiyle aynı atomik batch içinde oluşturulmalıdır; yetim kayıt oluşturulamaz ve mevcut bir takip kodunun üzerine yazılamaz.
- **Terminal State Locking**: `Teslim Edildi` veya `İptal Edildi` durumundaki siparişler müşteri tarafından tekrar değiştirilemez (yalnızca yönetici düzeltme yapabilir).
- **Strict Timestamps & Schema**: `createdAt` ve `updatedAt` alanları her zaman `request.time` sunucu zamanına eşit olmalıdır. Bilinmeyen veya fazladan ("shadow") alan kabul edilmez.
- **Private User Data**: `/users/{userId}`, `/users/{userId}/wishlist` ve `/users/{userId}/recommendations` yalnızca ilgili `userId` sahibine açıktır.
- **Women Producer Applications PII Isolation**: `/womenProducerApplications/{applicationId}` girişimci kadın üretici başvurularını (ad, telefon, e-posta, ilçe, ürün özeti) saklar. Başvuru oluşturma (`create`) sıkı şema, uzunluk, enum ve başlangıç durumu (`status == 'Yeni Başvuru'`) ile sunucu zamanı (`request.time`) doğrulaması altında herkese açıktır; ancak okuma (`get`, `list`), durum güncelleme (`update`) ve silme (`delete`) yalnızca doğrulanmış yöneticilere (`isAdmin()`) açıktır.

## 2. Dirty Dozen Saldırı Payload'ları (Hepsi `PERMISSION_DENIED` Dönmeli)
1. **Admin Olmadan Ürün Oluşturma**: Normal müşteri kimliğiyle `/products/hack-1` oluşturma.
2. **Shadow Field Enjeksiyonu (OrderTracking / WomenProducerApplication)**: Geçerli `/orderTracking/RZM-ABCD-2345` veya `/womenProducerApplications/app-1` payload'ına `"isVerified": true` veya fazladan alan ekleme.
3. **Spoofed Email**: `email: "cNk666@gmail.com"` ancak `email_verified: false` ile admin işlemi deneme.
4. **Başkasının Adına Sipariş**: `request.auth.uid = "userA"` iken `userId: "userB"` ile `/orders/ord1` oluşturma veya üye oturumu olmadan `isGuest: false` gönderme.
5. **Doğrudan Onaylı/Teslim Edildi Başlatma**: Sipariş oluştururken `status: "Teslim Edildi"` veya üretici başvurusu oluştururken `status: "Onaylandı"` gönderme.
6. **Fiyat/Toplam Manipülasyonu (Tutarsız/Negatif Tutar)**: `subtotal: 500`, `shippingFee: 89`, `total: 100` veya negatif tutarla sipariş oluşturma.
7. **PII Sızıntısı (GET/LIST on Orders or WomenProducerApplications)**: Misafir veya normal üye olarak `/orders/{orderId}` veya `/womenProducerApplications/{applicationId}` belgelerini okuma veya listeleme.
8. **Tracking Enumeration (LIST Scraping)**: `/orderTracking` koleksiyonu üzerinde `list` sorgusu çalıştırarak takip kodlarını kazıma.
9. **Yetim Takip veya Sipariş Kalemi (Orphan Write)**: Üst `/orders/{orderId}` olmadan tek başına `/orderTracking/RZM-ABCD-2345` veya `/orders/ghost/items/item1` oluşturma ya da mevcut bir misafir siparişe sonradan kalem ekleme.
10. **Terminal State Bypass & Guest Status Tampering**: Misafir kullanıcının `/orderTracking/{code}` durumunu `Teslim Edildi` yapmaya çalışması veya üyenin `İptal Edildi` durumundaki siparişi tekrar `Hazırlanıyor` yapması.
11. **ID Poisoning & Geçersiz Takip Kodu**: 200 karakterlik veya `^RZM-[A-Z0-9]{4}-[A-Z0-9]{4}$` desenine uymayan takip kodu (`../bad$id`, `RZM-12`) ile yazma/okuma denemesi.
12. **Client Timestamp Sahteciliği**: `createdAt` olarak `request.time` yerine geçmiş bir istemci tarihi gönderme.

## 3. Master Gate İlişki Haritası
- `admins/{adminId}`: Yetkili yönetici kimlikleri (`cNk666@gmail.com` verified veya bu koleksiyon).
- `categories/{categoryId}`: Genel vitrin kategori tanımları (`allow get, list: if true;`, yazma yalnızca `isAdmin()`).
- `products/{productId}`: Genel vitrin kataloğu (`allow get, list: if true;`, yazma yalnızca `isAdmin()`).
- `orders/{orderId}`: Sipariş ana belgesi ve teslimat PII'ı (`get/list` yalnızca sahip üye ve admin; `create` üye veya atomik misafir siparişi).
- `orders/{orderId}/items/{itemId}`: Üst siparişe `get()` / `getAfter()` ile bağlı satır öğeleri (misafir yalnızca yeni sipariş batch'inde oluşturabilir).
- `orderTracking/{trackingCode}`: PII içermeyen tekil takip projeksiyonu (`get` geçerli kodla herkese açık, `list` yasak, `create` atomik `orders/{orderId}` bağlantılı, `update` yalnızca admin veya kendi üye siparişini iptal eden sahip).
- `users/{userId}`, `users/{userId}/wishlist/{productId}`, `users/{userId}/recommendations/{recId}`: Kullanıcıya özel veriler.
- `womenProducerApplications/{applicationId}`: Girişimci kadın tedarikçi başvuruları (`create` sıkı şema ile herkese açık; `get/list/update/delete` yalnızca `isAdmin()`).
- `productStats/{productId}`: Kişisel veri (PII) içermeyen ürün tıklanma (`viewCount`) ve sepete ekleme (`cartAddCount`) sayaçları. Herkese açık `get/list`; yalnızca mevcut `/products/{productId}` için ilk oluşturma (`1/0` veya `0/1`) ve güncellemede tekil `+1` artışı (`viewCount == existing().viewCount + 1` veya `cartAddCount == existing().cartAddCount + 1`) kabul edilir. Keyfi sayaç manipülasyonu ve shadow alanlar reddedilir; sıfırlama ve silme yalnızca doğrulanmış `super_admin` ve `catalog` yöneticilerine açıktır.
