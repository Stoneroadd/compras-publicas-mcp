# Compras PÃºblicas MCP

Servidor MCP local para consultar directamente la API oficial de Mercado PÃºblico / ChileCompra.

## Herramientas

- `probar_conexion`: comprueba el ticket con una consulta diaria.
- `buscar_licitaciones`: filtra por texto, fecha y estado.
- `obtener_licitacion`: consulta una ficha por cÃ³digo.
- `resumir_mercado`: calcula mÃ©tricas de las licitaciones activas que devuelve la API para una fecha.

La bÃºsqueda de texto se filtra sobre la respuesta de la API. El resumen informa solo del dÃ­a consultado y no afirma cubrir el historial completo.

## PreparaciÃ³n

Requisitos: Node.js 18.18 o posterior y un ticket de API de ChileCompra.

```powershell
Copy-Item .env.example .env
notepad .env
npm install
npm run build
```

Define `MP_TICKET` en `.env`. Nunca lo subas a Git ni lo pegues en el chat. La API oficial requiere un ticket solicitado en ChileCompra.

## Conectar un cliente MCP

Copia `mcp.example.json` a la configuraciÃ³n MCP de tu cliente y cambia el valor de `MP_TICKET` localmente. En esta carpeta, compila primero con `npm run build`; el ejemplo apunta a `dist/server.js`.

El servidor usa transporte stdio. No abras una ventana de terminal manual para mantenerlo activo; el cliente MCP lo inicia bajo demanda.

## API oficial

El conector consulta `https://api.mercadopublico.cl/servicios/v1/publico/licitaciones.json`. La API exige ticket y ofrece consultas diarias, por cÃ³digo y por estado. Las bÃºsquedas por palabra se filtran localmente sobre los resultados que devuelve el servicio.
