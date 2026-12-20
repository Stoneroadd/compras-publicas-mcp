import dotenv from 'dotenv'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
dotenv.config({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../.env') })
import { McpServer } from '@modelcontextprotocol/server'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import * as z from 'zod/v4'

type Tender = {
  CodigoExterno?: string
  Nombre?: string
  Estado?: string
  Tipo?: string
  MontoEstimado?: number
  FechaCierre?: string
  Fechas?: { FechaCierre?: string }
  Comprador?: { NombreOrganismo?: string }
  [key: string]: unknown
}

const endpoint = 'https://api.mercadopublico.cl/servicios/v1/publico/licitaciones.json'

function todayChile() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Santiago',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(new Date())
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  return value('day') + value('month') + value('year')
}

async function queryApi(params: Record<string, string>): Promise<Tender[]> {
  const ticket = process.env.MP_TICKET?.trim()
  if (!ticket || ticket === 'ADD_VALID_TICKET_HERE') {
    throw new Error('Falta MP_TICKET. GuÃ¡rdalo localmente en .env y reinicia el MCP.')
  }

  const url = new URL(endpoint)
  url.searchParams.set('ticket', ticket)
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)

  const response = await fetch(url, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) throw new Error(`ChileCompra respondiÃ³ HTTP ${response.status}.`)

  const body = await response.text()
  let data: { Listado?: Tender[]; Mensaje?: string; Error?: string }
  try {
    data = JSON.parse(body)
  } catch {
    throw new Error('ChileCompra respondiÃ³ con contenido que no es JSON.')
  }
  if (!Array.isArray(data.Listado)) {
    throw new Error(data.Mensaje || data.Error || 'ChileCompra no incluyÃ³ el campo Listado.')
  }
  return data.Listado
}

const asText = (value: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }],
})
const asError = (error: unknown) => ({
  ...asText({ error: error instanceof Error ? error.message : String(error) }),
  isError: true,
})

const mcp = new McpServer({ name: 'compras-publicas-chile', version: '1.0.0' })

mcp.registerTool(
  'probar_conexion',
  {
    description: 'Prueba el ticket consultando licitaciones activas de hoy en la API oficial de ChileCompra.',
    inputSchema: z.object({}),
  },
  async () => {
    try {
      const fecha = todayChile()
      const licitaciones = await queryApi({ fecha, estado: 'activas' })
      return asText({ conectado: true, fuente: 'ChileCompra API', fecha, licitacionesDisponibles: licitaciones.length })
    } catch (error) {
      return asError(error)
    }
  },
)

mcp.registerTool(
  'buscar_licitaciones',
  {
    description: 'Busca licitaciones disponibles por fecha y filtra el resultado por cÃ³digo, nombre u organismo comprador. La API limita esta consulta a los datos diarios.',
    inputSchema: z.object({
      query: z.string().trim().max(200).optional(),
      fecha: z.string().regex(/^\d{8}$/).optional().describe('Fecha ddmmaaaa; por defecto hoy en Chile.'),
      estado: z.string().optional().describe('Estado aceptado por la API, por defecto activas.'),
      limite: z.number().int().min(1).max(100).default(25),
    }),
  },
  async ({ query, fecha, estado, limite }) => {
    try {
      const dia = fecha || todayChile()
      const rows = await queryApi({ fecha: dia, estado: estado || 'activas' })
      const term = query?.toLocaleLowerCase('es-CL')
      const matches = term
        ? rows.filter((row) =>
            [row.CodigoExterno, row.Nombre, row.Comprador?.NombreOrganismo]
              .some((value) => String(value || '').toLocaleLowerCase('es-CL').includes(term)),
          )
        : rows
      return asText({
        fuente: 'ChileCompra API',
        fecha: dia,
        consultadas: rows.length,
        encontradas: matches.length,
        licitaciones: matches.slice(0, limite),
      })
    } catch (error) {
      return asError(error)
    }
  },
)

mcp.registerTool(
  'obtener_licitacion',
  {
    description: 'Obtiene la ficha detallada de una licitaciÃ³n de Mercado PÃºblico usando su cÃ³digo externo.',
    inputSchema: z.object({ codigo: z.string().trim().min(3).max(40) }),
  },
  async ({ codigo }) => {
    try {
      const rows = await queryApi({ codigo })
      return asText(rows[0] ? { encontrada: true, licitacion: rows[0] } : { encontrada: false, codigo })
    } catch (error) {
      return asError(error)
    }
  },
)

mcp.registerTool(
  'resumir_mercado',
  {
    description: 'Resume licitaciones activas de una fecha con mÃ©tricas agregadas; no representa el historial completo.',
    inputSchema: z.object({ fecha: z.string().regex(/^\d{8}$/).optional() }),
  },
  async ({ fecha }) => {
    try {
      const dia = fecha || todayChile()
      const rows = await queryApi({ fecha: dia, estado: 'activas' })
      const byType = new Map<string, number>()
      const byBuyer = new Map<string, number>()
      let sumAmounts = 0
      let amountCount = 0
      let closingSoon = 0
      for (const row of rows) {
        const type = row.Tipo || 'Sin tipo'
        const buyer = row.Comprador?.NombreOrganismo || 'Sin organismo'
        byType.set(type, (byType.get(type) || 0) + 1)
        byBuyer.set(buyer, (byBuyer.get(buyer) || 0) + 1)
        if (typeof row.MontoEstimado === 'number' && Number.isFinite(row.MontoEstimado)) {
          sumAmounts += row.MontoEstimado
          amountCount++
        }
        const close = Date.parse(row.FechaCierre || row.Fechas?.FechaCierre || '')
        if (close >= Date.now() && close <= Date.now() + 7 * 86_400_000) closingSoon++
      }
      const rank = (items: Map<string, number>) =>
        [...items].map(([nombre, cantidad]) => ({ nombre, cantidad })).sort((a, b) => b.cantidad - a.cantidad)
      return asText({
        fuente: 'ChileCompra API',
        alcance: 'Licitaciones activas disponibles para el dÃ­a consultado; no cubre el historial completo.',
        fecha: dia,
        total: rows.length,
        cierresEnSieteDias: closingSoon,
        montosInformados: amountCount,
        sumaMontosInformados: sumAmounts,
        porTipo: rank(byType),
        principalesOrganismos: rank(byBuyer).slice(0, 10),
      })
    } catch (error) {
      return asError(error)
    }
  },
)

await mcp.connect(new StdioServerTransport())
