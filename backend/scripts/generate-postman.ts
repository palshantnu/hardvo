/** Generates postman/HARDVO.postman_collection.json — run `npm run postman`. */
import fs from 'fs';
import path from 'path';

type Ep = [method: string, path: string, name: string, auth: 'app' | 'delivery' | 'none' | 'optional', body?: unknown];

const groups: Record<string, Ep[]> = {
  'Main App · Auth (1–4)': [
    ['POST', '/auth/login', 'Login (Firebase idToken)', 'none', { idToken: '{{firebaseIdToken}}' }],
    ['POST', '/auth/login', 'Login (DEV bypass)', 'none', { phone: '9876543210' }],
    ['POST', '/auth/refresh', 'Refresh session', 'none', { refreshToken: '{{refreshToken}}' }],
    ['GET', '/auth/me', 'Current user', 'app'],
    ['POST', '/auth/logout', 'Logout', 'app'],
  ],
  'Main App · Home (5–12)': [
    ['GET', '/home', 'Home screen', 'optional'],
    ['GET', '/home/banners', 'Banners', 'none'],
    ['GET', '/home/offers', 'Offers', 'none'],
  ],
  'Main App · Catalog & Pricing (13–21)': [
    ['GET', '/categories', 'Categories', 'none'],
    ['GET', '/categories/1', 'Category detail', 'none'],
    ['GET', '/brands?categoryId=1', 'Brands', 'none'],
    ['GET', '/products?categoryId=1&sort=price_asc&page=1&pageSize=20', 'Product listing', 'optional'],
    ['GET', '/products/1', 'Product details (+variants, partner price)', 'optional'],
    ['GET', '/products/1/related', 'Related products', 'optional'],
    ['GET', '/products/1/similar', 'Similar products', 'optional'],
  ],
  'Main App · Search (22–27)': [
    ['GET', '/search?q=tap&brandIds=1,2&minPrice=100&maxPrice=5000&inStock=true&sort=relevance', 'Text search', 'optional'],
    ['GET', '/search/filters', 'Search filters', 'none'],
    ['GET', '/search/suggest?q=ta', 'Search suggestions', 'none'],
    ['POST', '/search/image', 'Image search (multipart: image)', 'optional'],
    ['POST', '/search/voice', 'Voice search (JSON: { text })', 'optional'],
  ],
  'Main App · AI Assistant': [
    ['POST', '/ai/chat', 'Chat (SSE: meta/status/delta/cards/action/done)', 'optional', { message: 'bhaiya 2 inch pvc elbow 10 piece cart me daal do' }],
    ['POST', '/ai/tools/search_products', 'Run one tool (search_products)', 'app', { args: { query: 'pvc elbow' } }],
    ['POST', '/ai/tools/view_cart', 'Run one tool (view_cart)', 'app', { args: {} }],
  ],
  'Main App · 3D Store (28–31)': [
    ['GET', '/store3d/sections', '3D sections', 'none'],
    ['GET', '/store3d/sections/plumbing/products', '3D section products', 'optional'],
  ],
  'Main App · Cart (32–36)': [
    ['GET', '/cart', 'Get cart + total', 'app'],
    ['POST', '/cart/items', 'Add to cart', 'app', { productId: 1, variantId: null, qty: 1 }],
    ['PATCH', '/cart/items/{{cartId}}', 'Change quantity', 'app', { qty: 2 }],
    ['DELETE', '/cart/items/{{cartId}}', 'Remove item', 'app'],
    ['DELETE', '/cart', 'Empty cart', 'app'],
    ['POST', '/cart/validate', 'Stock validation', 'app'],
  ],
  'Main App · Addresses & Profile (5, 37, 48–49)': [
    ['GET', '/addresses', 'List addresses', 'app'],
    ['POST', '/addresses', 'Add address', 'app', { fullName: 'Name', mobile: '9876543210', houseNo: 'B-204', landmark: 'Near park', addressType: 'Home', fullAddress: 'Sector 62, Noida', pincode: '201309', latitude: 28.62, longitude: 77.36, isDefault: true }],
    ['PUT', '/addresses/{{addressId}}', 'Update address', 'app', { fullName: 'Name', mobile: '9876543210', addressType: 'Work', fullAddress: 'Sector 63, Noida', pincode: '201301' }],
    ['POST', '/addresses/{{addressId}}/default', 'Set default address', 'app'],
    ['DELETE', '/addresses/{{addressId}}', 'Delete address', 'app'],
    ['GET', '/profile', 'Get profile', 'app'],
    ['PUT', '/profile', 'Update profile', 'app', { fullName: 'Name', email: 'name@example.com', gender: 'Male', dob: '1995-01-31' }],
    ['GET', '/profile/partner', 'Partner information', 'app'],
  ],
  'Main App · Checkout & Payment (19, 37–43)': [
    ['POST', '/checkout/summary', 'Price summary (cart)', 'app', { addressId: 1, couponCode: 'FLAT20', deliveryTip: 0 }],
    ['POST', '/checkout/summary', 'Price summary (Buy Now)', 'app', { addressId: 1, buyNow: { productId: 1, qty: 1 } }],
    ['POST', '/orders', 'Place order (COD)', 'app', { addressId: 1, paymentMethod: 'COD', contactName: 'Name', contactPhone: '9876543210', expectedTotal: 0 }],
    ['POST', '/orders', 'Place order (Online)', 'app', { addressId: 1, paymentMethod: 'ONLINE', couponCode: 'FLAT20' }],
    ['POST', '/payments/razorpay/verify', 'Verify payment', 'app', { orderId: 1, razorpayOrderId: 'order_x', razorpayPaymentId: 'pay_x', razorpaySignature: 'sig' }],
    ['POST', '/payments/failure', 'Report payment failure', 'app', { orderId: 1, razorpayOrderId: 'order_x', reason: 'User cancelled' }],
    ['POST', '/payments/retry', 'Retry payment', 'app', { orderId: 1 }],
  ],
  'Main App · Orders (44–47)': [
    ['GET', '/orders?page=1&pageSize=20', 'My orders', 'app'],
    ['GET', '/orders/{{orderId}}', 'Order details', 'app'],
    ['GET', '/orders/{{orderId}}/tracking', 'Order tracking', 'app'],
    ['POST', '/orders/{{orderId}}/cancel', 'Cancel order', 'app', { reason: 'Ordered by mistake' }],
  ],
  'Delivery App (1–8)': [
    ['POST', '/delivery/auth/login', 'Delivery login', 'none', { idToken: '{{firebaseIdToken}}' }],
    ['POST', '/delivery/auth/refresh', 'Delivery refresh', 'none', { refreshToken: '{{deliveryRefreshToken}}' }],
    ['GET', '/delivery/orders?scope=available', 'Available orders', 'delivery'],
    ['GET', '/delivery/orders?scope=assigned', 'Assigned orders', 'delivery'],
    ['GET', '/delivery/orders?scope=completed', 'Completed orders', 'delivery'],
    ['GET', '/delivery/orders/{{orderId}}', 'Order for delivery', 'delivery'],
    ['POST', '/delivery/orders/{{orderId}}/accept', 'Accept order', 'delivery'],
    ['GET', '/delivery/orders/{{orderId}}/pickup', 'Pickup location', 'delivery'],
    ['POST', '/delivery/orders/{{orderId}}/picked-up', 'Picked up', 'delivery', { latitude: 28.6, longitude: 77.3 }],
    ['POST', '/delivery/orders/{{orderId}}/out-for-delivery', 'Out for delivery', 'delivery'],
    ['POST', '/delivery/orders/{{orderId}}/confirm', 'Delivery confirmation (multipart: otp, photo, signature, latitude, longitude)', 'delivery'],
    ['POST', '/delivery/orders/{{orderId}}/complete', 'Complete order', 'delivery'],
  ],
};

const item = ([method, p, name, auth, body]: Ep) => {
  const raw = `{{baseUrl}}/api/v1${p}`;
  const [pathPart, query] = p.split('?');
  const multipart = /multipart/.test(name);
  return {
    name,
    request: {
      method,
      header: body && !multipart ? [{ key: 'Content-Type', value: 'application/json' }] : [],
      auth:
        auth === 'none'
          ? { type: 'noauth' }
          : { type: 'bearer', bearer: [{ key: 'token', value: auth === 'delivery' ? '{{deliveryToken}}' : '{{accessToken}}', type: 'string' }] },
      url: {
        raw,
        host: ['{{baseUrl}}'],
        path: ['api', 'v1', ...pathPart.split('/').filter(Boolean)],
        query: query ? query.split('&').map(kv => ({ key: kv.split('=')[0], value: kv.split('=')[1] })) : undefined,
      },
      body: multipart
        ? {
            mode: 'formdata',
            formdata: name.includes('Image search')
              ? [{ key: 'image', type: 'file', src: [] }]
              : [
                  { key: 'otp', value: '1234', type: 'text' },
                  { key: 'photo', type: 'file', src: [] },
                  { key: 'signature', type: 'file', src: [] },
                  { key: 'latitude', value: '28.6', type: 'text' },
                  { key: 'longitude', value: '77.3', type: 'text' },
                ],
          }
        : body
          ? { mode: 'raw', raw: JSON.stringify(body, null, 2) }
          : undefined,
    },
  };
};

const collection = {
  info: {
    name: 'HARDVO API',
    description: 'HARDVO Main App + Delivery App backend (hardvostore). Set baseUrl, then log in and paste accessToken / deliveryToken.',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  variable: [
    { key: 'baseUrl', value: 'http://localhost:4000' },
    { key: 'accessToken', value: '' },
    { key: 'refreshToken', value: '' },
    { key: 'deliveryToken', value: '' },
    { key: 'deliveryRefreshToken', value: '' },
    { key: 'firebaseIdToken', value: '' },
    { key: 'cartId', value: '1' },
    { key: 'addressId', value: '1' },
    { key: 'orderId', value: '1' },
  ],
  item: Object.entries(groups).map(([name, eps]) => ({ name, item: eps.map(item) })),
};

const out = path.resolve(__dirname, '..', 'postman', 'HARDVO.postman_collection.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(collection, null, 2));
console.log(`Wrote ${Object.values(groups).flat().length} requests → ${path.relative(process.cwd(), out)}`);
