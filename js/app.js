import { checkAuth, logout } from "./auth/auth.js";
import {
  obtenerClientes,
  desactivarCliente,
} from "./services/cliente.service.js";
import {
  escucharCotizaciones,
  obtenerCotizacionesPorMes,
  obtenerCotizacionesPorCliente,
  obtenerCotizacionesActivas,
  filtrarCotizacionesPorMes,
  eliminarCotizacion,
  obtenerCotizacionesEliminadas,
  restaurarCotizacion,
  actualizarPagoManual,
} from "./services/cotizacion.service.js";
import {
  obtenerAbonosPorCotizacion,
  obtenerAbonosPorCotizaciones,
  anularAbono,
} from "./services/abono.service.js";
import { obtenerInfoTasaBCV } from "./services/bcv.service.js";
import {
  renderizarCotizaciones,
  renderizarResumenDia,
  renderizarClientes,
  renderizarReporteClienteHTML,
  renderizarReporteMensualHTML,
  renderizarCotizacionesEliminadas,
  renderizarReportePagadasHTML,
  renderizarAbonosCotizacionHTML,
} from "./ui/renderer.js";
import {
  configurarModales,
  configurarFormCliente,
  configurarFormAbono,
  configurarFormCotizacion,
} from "./ui/modals.js";
import {
  getMesActual,
  getNombreMes,
  formatFechaCorta,
} from "./utils/dateUtils.js";
import { formatBs } from "./utils/currencyUtils.js";
import { cargarClientesEnSelect } from "./ui/selects.js";
import { setupTabs } from "./ui/tabs.js";
import { showToast } from "./utils/toast.js";
import { mostrarConfirmacion } from "./utils/dialog.js";

let unsubscribeCotizaciones = null;
let clientesCache = [];
let cotizacionesActivas = [];
let cotizacionesEliminadas = [];
const abonosCotizacionCache = new Map();

(async function init() {
  const user = await checkAuth();
  if (!user) return;

  document.getElementById("btnLogout")?.addEventListener("click", logout);

  const mesLargo = new Date().toLocaleString("es-ES", {
    month: "long",
    year: "numeric",
  });
  const currentMonthElem = document.getElementById("currentMonth");
  if (currentMonthElem) {
    currentMonthElem.textContent =
      mesLargo.charAt(0).toUpperCase() + mesLargo.slice(1);
  }

  setupTabs();
  configurarModales();

  const mesSelector = document.getElementById("mesSelector");
  const buscarInput = document.getElementById("buscarCliente");
  const filtroFechaDesde = document.getElementById("filtroFechaDesde");
  const filtroFechaHasta = document.getElementById("filtroFechaHasta");
  const filtroMoneda = document.getElementById("filtroMoneda");
  const filtroClienteCotizaciones = document.getElementById("filtroClienteCotizaciones");
  const busqueda = () => buscarInput?.value?.trim().toLowerCase() || "";

  /* ---------- Tasa BCV en el header ---------- */
  const CLASES_TASA = {
    ok: "text-xs bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-1 rounded-full font-semibold",
    aviso:
      "text-xs bg-amber-50 text-amber-700 border border-amber-200 px-2.5 py-1 rounded-full font-semibold",
    error:
      "text-xs bg-red-50 text-red-700 border border-red-200 px-2.5 py-1 rounded-full font-semibold",
  };

  async function mostrarTasa(force = false) {
    const el = document.getElementById("tasaBCV");
    const btn = document.getElementById("btnActualizarTasa");
    const icono = document.getElementById("iconActualizarTasa");
    if (!el) return;

    if (btn) btn.disabled = true;
    icono?.classList.add("fa-spin");

    try {
      const info = await obtenerInfoTasaBCV({ force });

      if (!(info.tasa > 0)) {
        el.textContent = "BCV: no disponible (ingrésala manualmente)";
        el.className = CLASES_TASA.error;
        el.title = "No se pudo consultar la tasa en ninguna fuente";
        if (force) showToast("No se pudo obtener la tasa BCV", "error");
        return;
      }

      const fuente = info.fechaFuente ? new Date(info.fechaFuente) : null;
      const fechaOk = fuente && !isNaN(fuente.getTime());
      const diasViejo = fechaOk
        ? (Date.now() - fuente.getTime()) / 86400000
        : 0;
      const vieja = diasViejo > 3;

      el.textContent =
        `BCV: ${formatBs(info.tasa)} / $` +
        (fechaOk ? ` (act. ${formatFechaCorta(info.fechaFuente)})` : "");
      el.className = !info.ok || vieja ? CLASES_TASA.aviso : CLASES_TASA.ok;
      el.title = [
        info.fuente ? `Fuente: ${info.fuente}` : "",
        fechaOk
          ? `Tasa actualizada: ${fuente.toLocaleString("es-VE")}`
          : "La fuente no indica fecha de actualización",
        info.consultadoAt
          ? `Consultada: ${new Date(info.consultadoAt).toLocaleString("es-VE")}`
          : "",
        !info.ok
          ? "No se pudo actualizar: se muestra la última tasa guardada"
          : "",
        vieja ? "La fuente tiene más de 3 días sin actualizarse" : "",
      ]
        .filter(Boolean)
        .join("\n");

      if (force) {
        showToast(
          info.ok
            ? "Tasa BCV actualizada"
            : "Sin conexión con la fuente: se mantiene la última tasa",
          info.ok ? "success" : "warning",
        );
      }
    } catch (error) {
      console.error("Error al mostrar la tasa:", error);
      el.textContent = "BCV: error (ver consola)";
      el.className = CLASES_TASA.error;
      el.title = String(error?.message || error);
    } finally {
      icono?.classList.remove("fa-spin");
      if (btn) btn.disabled = false;
    }
  }

  document
    .getElementById("btnActualizarTasa")
    ?.addEventListener("click", () => mostrarTasa(true));

  // Si la pestaña queda abierta, vuelve a consultar la tasa cada 30 minutos.
  setInterval(() => mostrarTasa(false), 30 * 60 * 1000);

  /* ---------- Clientes ---------- */
  function pintarClientes() {
    const b = busqueda();
    const lista = b
      ? clientesCache.filter((c) =>
          (c.nombreEmpresa || "").toLowerCase().includes(b),
        )
      : clientesCache;
    renderizarClientes(lista, "listaClientes");
  }

  async function cargarClientes() {
    try {
      clientesCache = await obtenerClientes();
      cargarClientesEnSelect("cotCliente", clientesCache);
      cargarClientesEnSelect("abonoCliente", clientesCache);
      cargarClientesEnSelect(
        "filtroClienteReporte",
        clientesCache,
        "Todos los clientes",
      );
      cargarClientesEnSelect(
        "filtroClienteCotizaciones",
        clientesCache,
        "Todos los clientes",
      );
      pintarClientes();
    } catch (error) {
      console.error("Error al cargar clientes:", error);
      showToast("Error al conectar con la base de datos", "error");
    }
  }

  /* ---------- Cotizaciones (tiempo real) ---------- */
  function pintarCotizaciones() {
    const b = busqueda();
    const desde = filtroFechaDesde?.value || "";
    const hasta = filtroFechaHasta?.value || "";
    const moneda = filtroMoneda?.value || "";
    const clienteId = filtroClienteCotizaciones?.value || "";
    const cotizacionesBase = (desde || hasta)
      ? cotizacionesActivas
      : filtrarCotizacionesPorMes(
          cotizacionesActivas,
          mesSelector?.value || getMesActual(),
        );
    const lista = cotizacionesBase.filter((cot) => {
      const fecha = String(cot.fechaEmision || "");
      return (!b ||
          (cot.clienteNombre || "").toLowerCase().includes(b) ||
          (cot.numeroFactura || "").toLowerCase().includes(b)) &&
        (!desde || fecha >= desde) &&
        (!hasta || fecha <= hasta) &&
        (!moneda || (cot.monedaOrigen || "USD") === moneda) &&
        (!clienteId || cot.clienteId === clienteId);
    });

    renderizarCotizaciones(lista, "tbodyCotizaciones", abonosCotizacionCache);
    renderizarResumenDia(cotizacionesActivas);
  }

  window.addEventListener("cargarAbonosCotizacion", async (event) => {
    const { cotizacionId, button, container } = event.detail;
    if (!button || !container) return;

    if (abonosCotizacionCache.has(cotizacionId)) {
      container.innerHTML = renderizarAbonosCotizacionHTML(
        abonosCotizacionCache.get(cotizacionId),
      );
      button.dataset.loaded = "true";
      return;
    }

    button.dataset.loading = "true";
    container.innerHTML = '<p class="text-sm text-gray-500">Cargando abonos...</p>';
    try {
      const abonos = await obtenerAbonosPorCotizacion(cotizacionId);
      abonosCotizacionCache.set(cotizacionId, abonos);
      container.innerHTML = renderizarAbonosCotizacionHTML(abonos);
      button.dataset.loaded = "true";
    } catch (error) {
      console.error("Error al cargar abonos de la cotización:", error);
      container.innerHTML = '<p class="text-sm text-red-600">No se pudieron cargar los abonos. Cierra y vuelve a abrir para reintentar.</p>';
      showToast("No se pudieron cargar los abonos", "error");
    } finally {
      button.dataset.loading = "false";
    }
  });

  function suscribirCotizaciones() {
    if (unsubscribeCotizaciones) {
      try {
        unsubscribeCotizaciones();
      } catch (err) {
        console.warn(err);
      }
    }
    unsubscribeCotizaciones = escucharCotizaciones("", (cotizaciones) => {
      abonosCotizacionCache.clear();
      cotizacionesActivas = cotizaciones;
      pintarCotizaciones();
    });
  }

  if (mesSelector) {
    mesSelector.value = getMesActual();
    mesSelector.addEventListener("change", () => {
      if (filtroFechaDesde) filtroFechaDesde.value = "";
      if (filtroFechaHasta) filtroFechaHasta.value = "";
      pintarCotizaciones();
    });
  }
  [filtroFechaDesde, filtroFechaHasta]
    .filter(Boolean)
    .forEach((filtro) => filtro.addEventListener("change", pintarCotizaciones));
  [filtroMoneda, filtroClienteCotizaciones]
    .filter(Boolean)
    .forEach((filtro) => filtro.addEventListener("change", pintarCotizaciones));

  if (buscarInput) {
    let timeoutId;
    buscarInput.addEventListener("input", () => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        pintarCotizaciones();
        pintarClientes();
      }, 250);
    });
    buscarInput.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        buscarInput.value = "";
        pintarCotizaciones();
        pintarClientes();
      }
    });
  }

  // Las cotizaciones y abonos se actualizan solos por onSnapshot; los clientes se recargan a mano
  configurarFormCliente(cargarClientes);
  configurarFormCotizacion();
  configurarFormAbono(() => abonosCotizacionCache.clear());

  await cargarClientes();
  suscribirCotizaciones();
  mostrarTasa();
  configurarReportes();

  /* ---------- Eventos de eliminación ---------- */
  window.addEventListener("eliminarCliente", async (e) => {
    const { clienteId, clienteNombre } = e.detail;
    const ok = await mostrarConfirmacion({
      titulo: "¿Desactivar cliente?",
      mensaje: `¿Desactivar al cliente "${clienteNombre}"? No aparecerá en los listados, pero sus cotizaciones se mantienen.`,
      textoBotonAceptar: "Desactivar",
      tipo: "danger",
    });
    if (!ok) return;
    try {
      await desactivarCliente(clienteId);
      showToast("Cliente desactivado con éxito", "success");
      await cargarClientes();
    } catch (error) {
      showToast("Error al desactivar el cliente", "error");
    }
  });

  window.addEventListener("eliminarCotizacion", async (e) => {
    const { cotizacionId, numeroFactura } = e.detail;
    const ok = await mostrarConfirmacion({
      titulo: "¿Eliminar cotización?",
      mensaje: `Se eliminará la cotización ${numeroFactura} y dejará de contarse en los consolidados, junto con sus abonos. Las cotizaciones no se pueden editar.`,
      textoBotonAceptar: "Eliminar",
      tipo: "danger",
    });
    if (!ok) return;
    try {
      await eliminarCotizacion(cotizacionId);
      showToast("Cotización eliminada", "success");
    } catch (error) {
      console.error(error);
      showToast("Error al eliminar la cotización", "error");
    }
  });

  window.addEventListener("cambiarPagoCotizacion", async (e) => {
    const { cotizacionId, pagada, checkbox } = e.detail;
    try {
      await actualizarPagoManual(cotizacionId, pagada);
      showToast(pagada ? "Cotización marcada como pagada" : "Pago manual restablecido", "success");
    } catch (error) {
      checkbox.checked = !pagada;
      console.error("Error al actualizar el estado de pago:", error);
      showToast("No se pudo actualizar el estado de pago", "error");
    }
  });

  async function cargarCotizacionesEliminadas() {
    try {
      cotizacionesEliminadas = await obtenerCotizacionesEliminadas();
      pintarCotizacionesEliminadas();
    } catch (error) {
      console.error("Error al cargar cotizaciones eliminadas:", error);
      showToast("No se pudieron cargar las cotizaciones eliminadas", "error");
    }
  }

  function pintarCotizacionesEliminadas() {
    const input = document.getElementById("buscarEliminadas");
    const termino = input?.value?.trim().toLowerCase() || "";
    const lista = termino
      ? cotizacionesEliminadas.filter((cot) =>
          (cot.clienteNombre || "").toLowerCase().includes(termino) ||
          (cot.numeroFactura || "").toLowerCase().includes(termino))
      : cotizacionesEliminadas;
    renderizarCotizacionesEliminadas(lista, "tbodyCotizacionesEliminadas");
  }

  document.getElementById("buscarEliminadas")
    ?.addEventListener("input", pintarCotizacionesEliminadas);
  document.querySelector('.tab-btn[data-view="eliminadas"]')
    ?.addEventListener("click", cargarCotizacionesEliminadas);

  window.addEventListener("restaurarCotizacion", async (e) => {
    const { cotizacionId, numeroFactura } = e.detail;
    const ok = await mostrarConfirmacion({
      titulo: "¿Restaurar cotización?",
      mensaje: `La cotización ${numeroFactura} volverá a aparecer en cotizaciones y reportes.`,
      textoBotonAceptar: "Restaurar",
    });
    if (!ok) return;
    try {
      await restaurarCotizacion(cotizacionId);
      showToast("Cotización restaurada", "success");
      await cargarCotizacionesEliminadas();
    } catch (error) {
      console.error("Error al restaurar cotización:", error);
      showToast(error.message || "No se pudo restaurar la cotización", "error");
    }
  });
})();

/* ============================== REPORTES ============================== */
function configurarReportes() {
  const btnPDF = document.getElementById("btnExportarPDF");
  const filtroMes = document.getElementById("filtroMesReporte");
  const filtroFechaDesde = document.getElementById("filtroFechaDesdeReporte");
  const filtroFechaHasta = document.getElementById("filtroFechaHastaReporte");
  const filtroMoneda = document.getElementById("filtroMonedaReporte");
  const filtroCliente = document.getElementById("filtroClienteReporte");
  const tipoReporte = document.getElementById("tipoReporte");
  const contenedor = document.getElementById("tablaReportesContainer");

  async function cargarReportes() {
    const mes = filtroMes?.value || getMesActual();
    const desde = filtroFechaDesde?.value || "";
    const hasta = filtroFechaHasta?.value || "";
    const moneda = filtroMoneda?.value || "";
    const clienteId = filtroCliente?.value || "";
    const tipo = tipoReporte?.value || "mensual";
    if (!contenedor) return;

    try {
      const cotizacionesBase = clienteId
        ? await obtenerCotizacionesPorCliente(clienteId)
        : (desde || hasta)
          ? await obtenerCotizacionesActivas()
          : await obtenerCotizacionesPorMes(mes);
      const cotizaciones = cotizacionesBase.filter((cot) => {
        if (cot.activo === false) return false;
        const fecha = String(cot.fechaEmision || "");
        return (!desde || fecha >= desde) &&
          (!hasta || fecha <= hasta) &&
          (!moneda || (cot.monedaOrigen || "USD") === moneda);
      });
      const referencia = (desde || hasta)
        ? `Rango ${desde || "inicio"} al ${hasta || "fin"}`
        : getNombreMes(mes);

      if (clienteId) {
        const clienteObj = clientesCache.find((c) => c.id === clienteId);
        const nombreCliente = clienteObj ? clienteObj.nombreEmpresa : "CLIENTE";

        if (tipo === "pagadas") {
          contenedor.innerHTML = renderizarReportePagadasHTML(
            nombreCliente,
            cotizaciones.filter((c) => c.estatus === "Pagado"),
          );
        } else {
          const cotizacionesPendientes = cotizaciones.filter((c) => c.estatus !== "Pagado");
          const abonos = await obtenerAbonosPorCotizaciones(
            cotizacionesPendientes.map((c) => c.id),
          );
          contenedor.innerHTML = renderizarReporteClienteHTML(
            nombreCliente,
            cotizacionesPendientes,
            abonos,
          );
        }
      } else {
        if (tipo === "pagadas") {
          contenedor.innerHTML = renderizarReportePagadasHTML(
            referencia,
            cotizaciones.filter((c) => c.estatus === "Pagado"),
          );
        } else {
          const cotizacionesPendientes = cotizaciones.filter((c) => c.estatus !== "Pagado");
          const abonos = await obtenerAbonosPorCotizaciones(
            cotizacionesPendientes.map((c) => c.id),
          );
          contenedor.innerHTML = renderizarReporteMensualHTML(
            referencia,
            cotizacionesPendientes,
            abonos,
          );
        }
      }
    } catch (error) {
      console.error("Error al generar vista de reporte:", error);
      showToast("Error al procesar el reporte", "error");
    }
  }

  if (filtroMes) {
    filtroMes.value = getMesActual();
    filtroMes.addEventListener("change", () => {
      if (filtroFechaDesde) filtroFechaDesde.value = "";
      if (filtroFechaHasta) filtroFechaHasta.value = "";
      cargarReportes();
    });
  }
  filtroFechaDesde?.addEventListener("change", cargarReportes);
  filtroFechaHasta?.addEventListener("change", cargarReportes);
  filtroMoneda?.addEventListener("change", cargarReportes);
  filtroCliente?.addEventListener("change", cargarReportes);
  tipoReporte?.addEventListener("change", cargarReportes);

  // Exportar: se abre el diálogo de impresión -> "Guardar como PDF"
  btnPDF?.addEventListener("click", () => {
    if (!contenedor || !contenedor.innerText.trim()) {
      showToast("No hay datos disponibles para exportar", "warning");
      return;
    }
    window.print();
  });

  // Anular abonos desde el reporte del cliente
  contenedor?.addEventListener("click", async (e) => {
    const btn = e.target.closest(".btn-anular-abono");
    if (!btn) return;

    const ok = await mostrarConfirmacion({
      titulo: "¿Anular abono?",
      mensaje:
        "El abono dejará de contarse y el monto volverá al saldo pendiente de la cotización.",
      textoBotonAceptar: "Anular",
      tipo: "danger",
    });
    if (!ok) return;

    try {
      await anularAbono(btn.dataset.abonoId);
      abonosCotizacionCache.clear();
      showToast("Abono anulado", "success");
      await cargarReportes();
    } catch (error) {
      console.error(error);
      showToast(`Error: ${error.message}`, "error");
    }
  });

  cargarReportes();
}