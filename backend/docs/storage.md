# ProfitLink storage setup

## Local development storage

Local storage is the default provider. No paid account or credentials are required.

Files are saved below:

```text
backend/uploads/vendors/<vendor-id>/<purpose>/
```

The uploads directory is excluded from Git and is not mounted with `express.static`.
Private storage keys are returned only to authorized vendors and remain private in public product responses.

Default local settings:

```env
STORAGE_PROVIDER=local
LOCAL_STORAGE_DIRECTORY=uploads
MAX_UPLOAD_SIZE_MB=50
```

## Postman upload example

Authenticate with an approved vendor JWT.

### Request

```http
POST http://localhost:5000/api/products/uploads/local
Authorization: Bearer <approved-vendor-jwt>
Content-Type: multipart/form-data
```

Form fields:

- `productId`: the owned product ObjectId
- `purpose`: `thumbnail`, `digitalFile`, or `courseMaterial`
- `file`: the multipart file

Example with Postman:

1. Select **Body**
2. Select **form-data**
3. Add `productId` as text
4. Add `purpose` as text
5. Add `file` as file

The successful response contains the private storage key. Keep it out of public API responses and source code.

## Attach storage metadata

After a local upload, the upload controller attaches metadata automatically for thumbnails and digital files.

For R2 or provider workflows, use:

```http
POST /api/products/:id/storage
Authorization: Bearer <vendor-jwt>
Content-Type: application/json
```

The key prefix must belong to the authenticated vendor and purpose.

## Download behavior

Local owner/admin download:

```http
POST http://localhost:5000/api/products/:id/download-url
Authorization: Bearer <owner-vendor-or-admin-jwt>
```

Customer downloads remain disabled until verified purchase records exist.

## Cloudflare R2

R2 remains available for later use:

```env
STORAGE_PROVIDER=r2
STORAGE_BUCKET=
STORAGE_REGION=auto
STORAGE_ACCESS_KEY_ID=
STORAGE_SECRET_ACCESS_KEY=
STORAGE_ENDPOINT=
STORAGE_FORCE_PATH_STYLE=true
```

Selecting `STORAGE_PROVIDER=r2` requires the bucket, region, access key, secret key, and endpoint.
Missing R2 credentials fail clearly and do not prevent local storage from working.
