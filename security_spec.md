# Atölye Kura Güvenlik Spesifikasyonu (Payload-First TDD)

## 1. Veri Değişmezleri (Data Invariants)
- **Catalog Integrity**: Yalnızca `isAdmin()` yetkisine sahip doğrulanmış yöneticiler `/products/{productId}` koleksiyonunda ürün oluşturabilir, güncelleyebilir veya silebilir.
- **Order Ownership & PII Isolation**: Her sipariş (`orders/{orderId}`) doğrulanmış (`email_verified == true`) bir kullanıcıya aittir (`userId == request.auth.uid`). Teslimat adresi ve telefon gibi kişisel veriler yalnızca sipariş sahibi ve yönetici tarafından okunabilir.
- **Atomic Line Items**: `/orders/{orderId}/items/{itemId}` alt koleksiyonundaki her satır öğesi, aynı atomik işlemde oluşturulan veya var olan bir üst siparişe (`getAfter`) bağlıdır; sahipsiz satır öğesi oluşturulamaz.
- **Terminal State Locking**: `Teslim Edildi` veya `İptal Edildi` durumundaki siparişler müşteri tarafından tekrar değiştirilemez (yalnızca yönetici düzeltme yapabilir).
- **Strict Timestamps & Schema**: `createdAt` ve `updatedAt` alanları her zaman `request.time` sunucu zamanına eşit olmalıdır. Bilinmeyen veya fazladan ("shadow") alan kabul edilmez.
- **Private User Data**: `/users/{userId}/wishlist` ve `/users/{userId}/recommendations` alt koleksiyonlarına yalnızca ilgili `userId` sahibi erişebilir.

## 2. Dirty Dozen Saldırı Payload'ları (Hepsi `PERMISSION_DENIED` Dönmeli)
1. **Admin Olmadan Ürün Oluşturma**: Normal müşteri kimliğiyle `/products/hack-1` oluşturma.
2. **Shadow Field Enjeksiyonu (Product)**: Geçerli admin payload'ına `"isVerified": true` ekleme.
3. **Spoofed Email**: `email: "cNk666@gmail.com"` ancak `email_verified: false` ile admin işlemi deneme.
4. **Başkasının Adına Sipariş**: `request.auth.uid = "userA"` iken `userId: "userB"` ile `/orders/ord1` oluşturma.
5. **Doğrudan Kargoda/Teslim Edildi Başlatma**: Sipariş oluştururken `status: "Teslim Edildi"` gönderme.
6. **Fiyat/Toplam Manipülasyonu (Negatif Tutar)**: `subtotal: -100`, `total: -100` ile sipariş oluşturma.
7. **PII Sızıntısı (GET)**: `userB` olarak `userA`'nın `/orders/ordA` belgesini okuma.
8. **Blanket List Scraping**: `userId` filtresi olmadan `/orders` üzerinde tüm siparişleri listeleme (admin olmayan).
9. **Yetim Sipariş Kalemi (Orphan Item)**: Var olmayan bir `orderId` altına `/orders/ghost/items/item1` yazma.
10. **Terminal State Bypass**: `İptal Edildi` durumundaki siparişi müşterinin tekrar `Hazırlanıyor` yapmaya çalışması.
11. **ID Poisoning**: 200 karakterlik veya özel karakterli (`../bad$id`) belge kimliğiyle yazma denemesi.
12. **Client Timestamp Sahteciliği**: `createdAt` olarak `request.time` yerine geçmiş bir istemci tarihi gönderme.

## 3. Master Gate İlişki Haritası
- `admins/{adminId}`: Yetkili yönetici kimlikleri (`cNk666@gmail.com` verified veya bu koleksiyon).
- `products/{productId}`: Genel vitrin kataloğu (`allow get, list: if true;`, yazma yalnızca `isAdmin()`).
- `orders/{orderId}`: Sipariş ana belgesi ve teslimat PII'ı.
- `orders/{orderId}/items/{itemId}`: Üst siparişe `get()` / `getAfter()` ile bağlı satır öğeleri.
- `users/{userId}/wishlist/{productId}`: Kullanıcıya özel favoriler.
- `users/{userId}/recommendations/{recId}`: Kullanıcıya özel kaydedilmiş AI önerileri.
