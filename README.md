# Horma

Inventario, ventas y catálogo para zapaterías, con **búsqueda por foto**. PWA multi-tienda (se instala en teléfono y escritorio).

## Qué hace

| Problema en la tienda | Cómo lo resuelve Horma |
|---|---|
| Los zapatos no tienen caja ni código | Se registran con foto; se encuentran con otra foto (top 3 más parecidos) |
| ¿Hay talla 38 en negro? | Inventario por modelo → color → talla, con filtros y regla de tallas |
| Vender rápido en mostrador | Foto → elegir coincidencia → tocar talla → cobrar |
| Stock que no cuadra | Libro de movimientos: cada entrada, venta, ajuste y anulación queda registrada |
| Catálogo desactualizado | Catálogo público que se arma solo con lo que hay en existencia, con pedido por WhatsApp |
| Varias tiendas | Multi-tienda con datos aislados por RLS; roles dueño/empleado |

## Stack

- **Frontend:** React 19 + TypeScript + Vite 8, Tailwind CSS 4, TanStack Query, React Router 7, vite-plugin-pwa
- **Backend:** Supabase (Postgres 17 + RLS, Auth, Storage, pgvector)
- **Búsqueda por foto:** MobileCLIP corriendo en el navegador con transformers.js (Web Worker). Sin costo por uso ni API externa. Los vectores se guardan en `variant_photos.embedding` y se comparan con `match_variants()` (HNSW, coseno).

## Correr en local

```bash
cp .env.example .env
npm install
npm run dev
```

## Base de datos

Migraciones en `supabase/migrations/`, en orden. Piezas clave:

- `inventory` (vista): una fila por variante con tallas y existencias en JSON
- `register_sale()` — venta atómica; valida stock con bloqueo por tienda
- `void_sale()` — anula y devuelve los pares al inventario
- `match_variants()` — top-k variantes por similitud de imagen, solo del mismo modelo de embeddings
- `public_catalog(slug)` — lo único expuesto sin sesión; solo productos con existencias

El stock nunca se edita directo: es la suma de `stock_movements`. Las ventas solo se crean por RPC.

## Desplegar (Vercel)

1. Importa este repo en vercel.com (framework: Vite).
2. Variables de entorno: las de `.env.example`.
3. En Supabase → Authentication → URL Configuration, pon la URL de Vercel como *Site URL* y en *Redirect URLs*.

## Estructura

```
src/
  lib/          supabase, sesión, carrito, consultas, embeddings, formato
  workers/      embed.worker.ts (modelo de imágenes)
  components/   AppShell, SizeRuler, PhotoPicker, VariantEditor, ui
  pages/        Inventario, Registrar, Detalle, Buscar, Vender, Ventas, Ajustes, Catálogo
supabase/migrations/
```
