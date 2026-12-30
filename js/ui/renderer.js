import { formatFechaCorta, formatFechaConAnio, aFecha, aISODia, getHoy } from '../utils/dateUtils.js';
import { formatUSD, formatBs, round2 } from '../utils/currencyUtils.js';
import { escapeHTML as e } from '../utils/html.js';

/* ============================ COTIZACIONES ============================ */
export function renderizarCotizaciones(cotizaciones, containerId, abonosCache = new Map()) {
    const tbody = document.getElementById(containerId);
    if (!tbody) return;

    if (!cotizaciones || cotizaciones.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="11" class="px-4 py-8 text-center text-gray-500">
                    <i class="fas fa-inbox text-2xl block mb-2 text-gray-400"></i>
                    No hay cotizaciones para este mes
                </td>
            </tr>
        `;
        actualizarTotales({ totalBs: 0, totalUSD: 0, totalSaldo: 0 });
        return;
    }

    let html = '';
    let totalBs = 0, totalUSD = 0, totalSaldo = 0;

    cotizaciones.forEach(cot => {
        totalBs += cot.montoDeudaBs || 0;
        totalUSD += cot.montoDeudaUSD || 0;
        totalSaldo += cot.saldoPendiente || 0;

        const badgeColor = cot.estatus === 'Pagado' ? 'bg-green-100 text-green-800' :
                           cot.estatus === 'Vencido' ? 'bg-red-100 text-red-800' :
                           'bg-blue-100 text-blue-800';
        const icono = cot.estatus === 'Pagado' ? 'fa-check-circle' :
                      cot.estatus === 'Vencido' ? 'fa-exclamation-circle' : 'fa-clock';
        const pagadaPorAbonos = (Number(cot.montoPagadoUSD) || 0) >=
            (Number(cot.montoDeudaUSD) || 0) - 0.01;

        const obs = cot.observaciones
            ? `<i class="fas fa-comment-dots text-gray-400 ml-1" title="${e(cot.observaciones)}"></i>` : '';
        const abonosCargados = abonosCache.has(cot.id);

        html += `
            <tr class="hover:bg-gray-50 transition cursor-pointer" data-cotizacion-row>
                <td data-label="Factura" class="px-4 py-3 text-sm font-mono whitespace-nowrap">
                    <button type="button" class="btn-toggle-abonos inline-flex items-center gap-2 text-left hover:text-blue-700"
                            aria-expanded="false" aria-controls="abonos-cot-${e(cot.id)}"
                            data-cotizacion-id="${e(cot.id)}" data-loaded="${abonosCargados}">
                        <i class="fas fa-chevron-right text-xs text-gray-400 transition-transform"></i>
                        <span>${e(cot.numeroFactura) || '-'}</span>
                    </button>${obs}
                </td>
                <td data-label="Emisión" class="px-4 py-3 text-sm">${formatFechaCorta(cot.fechaEmision)}</td>
                <td data-label="Crédito (días)" class="px-4 py-3 text-sm text-center">${cot.diasCredito || 5}</td>
                <td data-label="Vence" class="px-4 py-3 text-sm">${formatFechaCorta(cot.fechaVencimiento)}</td>
                <td data-label="Cliente" class="px-4 py-3 text-sm font-medium">${e(cot.clienteNombre) || '-'}</td>
                <td data-label="Deuda Bs" class="px-4 py-3 text-sm text-right whitespace-nowrap">${cot.montoDeudaBs ? formatBs(cot.montoDeudaBs) : '-'}</td>
                <td data-label="Deuda USD" class="px-4 py-3 text-sm text-right font-medium whitespace-nowrap">${formatUSD(cot.montoDeudaUSD)}</td>
                <td data-label="Saldo USD" class="px-4 py-3 text-sm text-right font-bold whitespace-nowrap ${cot.saldoPendiente > 0 ? 'text-red-600' : 'text-green-600'}">
                    ${formatUSD(cot.saldoPendiente)}
                </td>
                <td data-label="Días vencidos" class="px-4 py-3 text-sm text-center ${cot.diasVencidos > 0 ? 'text-red-600 font-bold' : 'text-gray-400'}">
                    ${cot.diasVencidos > 0 ? cot.diasVencidos : '-'}
                </td>
                <td data-label="Estado" class="px-4 py-3 text-sm text-center">
                    <span class="px-2.5 py-1 rounded-full text-xs font-semibold inline-flex items-center ${badgeColor}">
                        <i class="fas ${icono} mr-1.5"></i>${e(cot.estatus)}
                    </span>
                </td>
                <td data-label="Acciones" class="px-4 py-3 text-sm text-center">
                    <div class="flex justify-center gap-2">
                        <button type="button" class="btn-editar-cotizacion px-2 py-1 text-xs text-blue-700 hover:bg-blue-50 rounded transition cursor-pointer"
                                data-cotizacion-id="${e(cot.id)}" title="Editar cotización" aria-label="Editar cotización ${e(cot.numeroFactura)}">
                            <i class="fas fa-pen"></i>
                        </button>
                        <label class="inline-flex items-center gap-1 text-xs text-gray-600" title="Marcar cotización como pagada">
                            <input type="checkbox" class="toggle-pago-cotizacion rounded text-green-600 focus:ring-green-500"
                                   data-cotizacion-id="${e(cot.id)}"
                                   ${cot.estatus === 'Pagado' ? 'checked' : ''}
                                   ${cot.estatus === 'Pagado' && pagadaPorAbonos ? 'disabled' : ''}>
                            Pagada
                        </label>
                        ${cot.estatus !== 'Pagado' ? `
                            <button type="button" class="btn-abono px-2.5 py-1 text-xs font-medium bg-green-50 text-green-700 hover:bg-green-100 rounded transition border border-green-200 shadow-sm cursor-pointer"
                                    data-cotizacion-id="${e(cot.id)}"
                                    data-cliente-id="${e(cot.clienteId)}"
                                    data-saldo="${cot.saldoPendiente}">
                                <i class="fas fa-hand-holding-usd mr-1"></i> Abono
                            </button>` : ''}
                        <button type="button" class="btn-eliminar-cotizacion px-2 py-1 text-xs text-gray-400 hover:text-red-600 rounded transition cursor-pointer"
                                data-cotizacion-id="${e(cot.id)}"
                                data-factura="${e(cot.numeroFactura)}" title="Eliminar cotización">
                            <i class="fas fa-trash-alt"></i>
                        </button>
                    </div>
                </td>
            </tr>
            <tr class="hidden bg-gray-50">
                <td colspan="11" class="px-6 py-4">
                    <div id="abonos-cot-${e(cot.id)}" data-abonos-container class="rounded-lg border border-gray-200 bg-white p-3">
                        ${abonosCargados
                            ? renderizarAbonosCotizacionHTML(abonosCache.get(cot.id))
                            : '<p class="text-sm text-gray-500">Cargando abonos...</p>'}
                    </div>
                </td>
            </tr>
        `;
    });

    tbody.innerHTML = html;
    actualizarTotales({ totalBs, totalUSD, totalSaldo });

    function alternarAbonos(btn) {
        const expanded = btn.getAttribute('aria-expanded') !== 'true';
        const detailRow = btn.closest('tr').nextElementSibling;
        const icon = btn.querySelector('i');
        btn.setAttribute('aria-expanded', String(expanded));
        detailRow.classList.toggle('hidden', !expanded);
        icon.classList.toggle('rotate-90', expanded);

        if (expanded && btn.dataset.loaded !== 'true' && btn.dataset.loading !== 'true') {
            const container = detailRow.querySelector('[data-abonos-container]');
            window.dispatchEvent(new CustomEvent('cargarAbonosCotizacion', {
                detail: {
                    cotizacionId: btn.dataset.cotizacionId,
                    button: btn,
                    container
                }
            }));
        }
    }

    tbody.querySelectorAll('.btn-toggle-abonos').forEach(btn => {
        btn.addEventListener('click', function (event) {
            event.stopPropagation();
            alternarAbonos(this);
        });
    });

    tbody.querySelectorAll('tr[data-cotizacion-row]').forEach(row => {
        row.addEventListener('click', function (event) {
            if (event.target.closest('button, input, label, a')) return;
            alternarAbonos(this.querySelector('.btn-toggle-abonos'));
        });
    });

    tbody.querySelectorAll('.btn-abono').forEach(btn => {
        btn.addEventListener('click', function () {
            window.dispatchEvent(new CustomEvent('abrirModalAbono', {
                detail: {
                    cotizacionId: this.dataset.cotizacionId,
                    clienteId: this.dataset.clienteId,
                    saldo: parseFloat(this.dataset.saldo)
                }
            }));
        });
    });

    tbody.querySelectorAll('.btn-editar-cotizacion').forEach(btn => {
        btn.addEventListener('click', function () {
            window.dispatchEvent(new CustomEvent('editarCotizacion', {
                detail: { cotizacionId: this.dataset.cotizacionId }
            }));
        });
    });

    tbody.querySelectorAll('.btn-eliminar-cotizacion').forEach(btn => {
        btn.addEventListener('click', function () {
            window.dispatchEvent(new CustomEvent('eliminarCotizacion', {
                detail: {
                    cotizacionId: this.dataset.cotizacionId,
                    numeroFactura: this.dataset.factura
                }
            }));
        });
    });

    tbody.querySelectorAll('.toggle-pago-cotizacion').forEach(input => {
        input.addEventListener('change', function () {
            window.dispatchEvent(new CustomEvent('cambiarPagoCotizacion', {
                detail: {
                    cotizacionId: this.dataset.cotizacionId,
                    pagada: this.checked,
                    checkbox: this
                }
            }));
        });
    });
}

export function renderizarAbonosCotizacionHTML(abonos = []) {
    if (!abonos.length) {
        return '<p class="text-sm text-gray-500">Esta cotización no tiene abonos registrados.</p>';
    }

    const filas = abonos.map(abono => {
        const montoUSD = Number(abono.montoUSD ?? abono.montoAbonadoUSD) || 0;
        const montoBs = Number(abono.montoBs) || 0;
        const tasaBCV = Number(abono.tasaBCV) || 0;

        return `
            <tr class="border-t border-gray-100">
                <td class="px-3 py-2">${formatFechaConAnio(abono.fechaAbono || abono.fecha)}</td>
                <td class="px-3 py-2">${e(abono.metodoPago) || '-'}</td>
                <td class="px-3 py-2 text-right whitespace-nowrap">${montoBs ? formatBs(montoBs) : '-'}</td>
                <td class="px-3 py-2 text-right whitespace-nowrap">${tasaBCV ? formatBs(tasaBCV).replace('Bs ', '') : '-'}</td>
                <td class="px-3 py-2 text-right font-medium whitespace-nowrap">${formatUSD(montoUSD)}</td>
            </tr>
        `;
    }).join('');

    return `
        <div class="overflow-x-auto">
            <table class="w-full text-left text-xs text-gray-700">
                <thead class="bg-gray-50 text-gray-500 uppercase">
                    <tr>
                        <th class="px-3 py-2">Fecha</th>
                        <th class="px-3 py-2">Método de pago</th>
                        <th class="px-3 py-2 text-right">Monto Bs</th>
                        <th class="px-3 py-2 text-right">Tasa BCV</th>
                        <th class="px-3 py-2 text-right">Monto $</th>
                    </tr>
                </thead>
                <tbody>${filas}</tbody>
            </table>
        </div>
    `;
}

export function renderizarCotizacionesEliminadas(cotizaciones = [], containerId) {
    const tbody = document.getElementById(containerId);
    if (!tbody) return;
    if (!cotizaciones.length) {
        tbody.innerHTML = '<tr><td colspan="6" class="px-4 py-8 text-center text-gray-500">No hay cotizaciones eliminadas</td></tr>';
        return;
    }

    tbody.innerHTML = cotizaciones.map((cot) => `
        <tr>
            <td class="px-4 py-3 font-mono">${e(cot.numeroFactura) || '-'}</td>
            <td class="px-4 py-3">${formatFechaCorta(cot.fechaEmision)}</td>
            <td class="px-4 py-3">${e(cot.clienteNombre) || '-'}</td>
            <td class="px-4 py-3 text-right whitespace-nowrap">${cot.montoDeudaBs ? formatBs(cot.montoDeudaBs) : '-'}</td>
            <td class="px-4 py-3 text-right whitespace-nowrap">${formatUSD(cot.montoDeudaUSD)}</td>
            <td class="px-4 py-3 text-center">
                <button type="button" class="btn-restaurar-cotizacion px-3 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded border border-blue-200"
                    data-cotizacion-id="${e(cot.id)}" data-factura="${e(cot.numeroFactura)}">
                    <i class="fas fa-undo mr-1"></i>Restaurar
                </button>
            </td>
        </tr>
    `).join('');

    tbody.querySelectorAll('.btn-restaurar-cotizacion').forEach((btn) => {
        btn.addEventListener('click', function () {
            window.dispatchEvent(new CustomEvent('restaurarCotizacion', {
                detail: {
                    cotizacionId: this.dataset.cotizacionId,
                    numeroFactura: this.dataset.factura
                }
            }));
        });
    });
}

function actualizarTotales(totales) {
    const elemBs = document.getElementById('totalBs');
    const elemUSD = document.getElementById('totalUSD');
    const elemSaldo = document.getElementById('totalSaldo');

    if (elemBs) elemBs.textContent = formatBs(totales.totalBs || 0);
    if (elemUSD) elemUSD.textContent = formatUSD(totales.totalUSD || 0);
    if (elemSaldo) elemSaldo.textContent = formatUSD(totales.totalSaldo || 0);
}

// Consolidado del día: lo cargado hoy
export function renderizarResumenDia(cotizaciones = []) {
    const hoy = getHoy();
    // Filtramos por fechaCarga O por createdAt del día de hoy
    const delDia = cotizaciones.filter(c => {
        if (c.fechaCarga === hoy) return true;
        if (c.createdAt) {
            const d = c.createdAt.toDate ? c.createdAt.toDate() : new Date(c.createdAt);
            return aISODia(d) === hoy;
        }
        return false;
    });
    const total = delDia.reduce((acc, c) => acc + (c.montoDeudaUSD || 0), 0);

    const cant = document.getElementById('resumenHoyCant');
    const usd = document.getElementById('resumenHoyUSD');
    if (cant) cant.textContent = delDia.length;
    if (usd) usd.textContent = formatUSD(total);
}

/* ============================== CLIENTES ============================== */
export function renderizarClientes(clientes, containerId) {
    const container = document.getElementById(containerId);
    if (!container) return;

    if (!clientes || clientes.length === 0) {
        container.innerHTML = `
            <div class="col-span-full text-center py-12 text-gray-500 bg-gray-50 rounded-lg border-2 border-dashed border-gray-200">
                <i class="fas fa-users text-4xl block mb-3 text-gray-300"></i>
                <p class="text-lg font-medium">No hay clientes registrados</p>
                <p class="text-sm mt-1">Haz clic en <span class="font-bold text-green-600">"Nuevo Cliente"</span> para comenzar</p>
            </div>
        `;
        return;
    }

    container.innerHTML = clientes.map(cliente => {
        const fecha = aFecha(cliente.createdAt);
        return `
        <div class="bg-white border border-gray-200 rounded-lg p-4 hover:shadow-md transition-shadow hover:border-blue-300 relative group">
            <div class="flex items-start justify-between">
                <div class="flex-1 min-w-0 pr-6">
                    <h4 class="font-bold text-gray-800 truncate" title="${e(cliente.nombreEmpresa)}">${e(cliente.nombreEmpresa)}</h4>
                    ${cliente.telefono ? `
                        <p class="text-sm text-gray-600 mt-1 flex items-center">
                            <i class="fas fa-phone mr-2 text-gray-400 text-xs"></i>${e(cliente.telefono)}
                        </p>` : ''}
                    ${cliente.direccion ? `
                        <p class="text-sm text-gray-600 mt-0.5 flex items-center">
                            <i class="fas fa-map-marker-alt mr-2 text-gray-400 text-xs"></i>${e(cliente.direccion)}
                        </p>` : ''}
                </div>
                <div class="flex items-center gap-1">
                    <button type="button"
                            class="btn-editar-cliente text-gray-400 hover:text-blue-600 p-1.5 rounded transition cursor-pointer"
                            data-cliente-id="${e(cliente.id)}"
                            title="Editar cliente" aria-label="Editar cliente ${e(cliente.nombreEmpresa)}">
                        <i class="fas fa-pen text-sm"></i>
                    </button>
                    <button type="button"
                            class="btn-eliminar-cliente text-gray-400 hover:text-red-600 p-1.5 rounded transition cursor-pointer"
                            data-cliente-id="${e(cliente.id)}"
                            data-cliente-nombre="${e(cliente.nombreEmpresa)}"
                            title="Desactivar cliente">
                        <i class="fas fa-trash-alt text-sm"></i>
                    </button>
                </div>
            </div>
            <div class="mt-3 pt-2 border-t border-gray-100 flex justify-between items-center text-xs text-gray-400">
                <span class="font-mono text-[10px]">ID: ${e(cliente.id.slice(0, 8))}...</span>
                <span>
                    <i class="fas fa-calendar-alt mr-1"></i>
                    ${fecha ? formatFechaConAnio(fecha) : 'Reciente'}
                </span>
            </div>
        </div>`;
    }).join('');

    container.querySelectorAll('.btn-editar-cliente').forEach(btn => {
        btn.addEventListener('click', function () {
            window.dispatchEvent(new CustomEvent('editarCliente', {
                detail: { clienteId: this.dataset.clienteId }
            }));
        });
    });

    container.querySelectorAll('.btn-eliminar-cliente').forEach(btn => {
        btn.addEventListener('click', function () {
            window.dispatchEvent(new CustomEvent('eliminarCliente', {
                detail: { clienteId: this.dataset.clienteId, clienteNombre: this.dataset.clienteNombre }
            }));
        });
    });
}

const ACCIONES_AUDITORIA = {
    crear: 'Creación',
    editar: 'Edición',
    eliminar: 'Eliminación',
    restaurar: 'Restauración',
    marcar_pagada: 'Marcada como pagada',
    reabrir_pago: 'Pago restablecido',
    registrar_abono: 'Abono registrado',
    anular_abono: 'Abono anulado',
    desactivar: 'Cliente desactivado'
};

const CAMPOS_AUDITORIA = {
    nombreEmpresa: 'Nombre',
    telefono: 'Teléfono',
    direccion: 'Dirección',
    numeroFactura: 'Factura',
    clienteNombre: 'Cliente',
    fechaEmision: 'Emisión',
    montoDeudaUSD: 'Deuda USD',
    montoDeudaBs: 'Deuda Bs',
    observaciones: 'Observaciones',
    montoUSD: 'Abono USD',
    montoBs: 'Abono Bs',
    metodoPago: 'Método',
    fechaAbono: 'Fecha de pago',
    tasaBCV: 'Tasa BCV'
};

function renderizarCambiosAuditoria(cambios = {}) {
    if (cambios.anterior && cambios.nuevo) {
        return Object.keys(cambios.nuevo)
            .filter(clave => cambios.anterior[clave] !== cambios.nuevo[clave])
            .map(clave => {
                const nombre = CAMPOS_AUDITORIA[clave] || clave;
                const anterior = cambios.anterior[clave] ?? '—';
                const nuevo = cambios.nuevo[clave] ?? '—';
                return `${nombre}: ${anterior} → ${nuevo}`;
            })
            .join(' · ');
    }

    return [
        cambios.montoUSD != null ? `Abono ${formatUSD(cambios.montoUSD)}` : '',
        cambios.montoBs ? formatBs(cambios.montoBs) : '',
        cambios.metodoPago || '',
        cambios.fechaAbono ? formatFechaConAnio(cambios.fechaAbono) : ''
    ].filter(Boolean).join(' · ');
}

export function renderizarHistorialAuditoria(eventos = [], containerId = 'tbodyAuditoria') {
    const tbody = document.getElementById(containerId);
    if (!tbody) return;
    if (!eventos.length) {
        tbody.innerHTML = '<tr><td colspan="4" class="px-4 py-8 text-center text-gray-500">Todavía no hay movimientos registrados.</td></tr>';
        return;
    }

    tbody.innerHTML = eventos.map(evento => {
        const fecha = evento.creadoAt?.toDate ? evento.creadoAt.toDate() : evento.creadoAt;
        const fechaValida = aFecha(fecha);
        const detalle = [evento.descripcion, renderizarCambiosAuditoria(evento.cambios)]
            .filter(Boolean)
            .join(' · ');
        return `
            <tr>
                <td class="px-4 py-3 whitespace-nowrap">${fechaValida ? `${formatFechaConAnio(fechaValida)} ${fechaValida.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' })}` : 'Pendiente'}</td>
                <td class="px-4 py-3">${e(evento.usuario) || '-'}</td>
                <td class="px-4 py-3 whitespace-nowrap">${e(ACCIONES_AUDITORIA[evento.accion] || evento.accion || '-')}</td>
                <td class="px-4 py-3 min-w-[240px]">${e(detalle) || '-'}</td>
            </tr>
        `;
    }).join('');
}

/* ========================= REPORTE POR CLIENTE ========================= */
// Formato "RESUMEN CLIENTE 2026"
function agruparAbonosPorCotizacion(abonos) {
    const abonosPorCotizacion = new Map();
    abonos.forEach(abono => {
        const abonosCotizacion = abonosPorCotizacion.get(abono.cotizacionId) || [];
        abonosCotizacion.push(abono);
        abonosPorCotizacion.set(abono.cotizacionId, abonosCotizacion);
    });
    return abonosPorCotizacion;
}

function sumarAbonosUSD(abonos) {
    return round2(abonos.reduce(
        (total, abono) => total + (Number(abono.montoUSD ?? abono.montoAbonadoUSD) || 0),
        0,
    ));
}

function renderizarFilaDetalleAbonos(cotizacion, abonos, colspan, td) {
    if (!abonos.length) return '';
    return `
        <tr style="page-break-inside: avoid; background:#f8fafc;">
            <td colspan="${colspan}" style="${td} padding:10px 14px;">
                <div style="font-weight:700; color:#1e3a8a; margin-bottom:6px;">
                    Abonos de la cotización ${e(cotizacion.numeroFactura) || '-'}
                </div>
                ${renderizarAbonosCotizacionHTML(abonos)}
            </td>
        </tr>
    `;
}

export function renderizarReporteClienteHTML(nombreCliente, cotizaciones = [], abonos = []) {
    const td = 'border: 1px solid #d1d5db; padding: 7px;';
    let totalBs = 0;
    let totalUSD = 0;
    let totalAbonadoUSD = 0;
    let totalRestanteUSD = 0;
    const abonosPorCotizacion = agruparAbonosPorCotizacion(abonos);

    const filasCotizaciones = cotizaciones.map((cot, index) => {
        const montoDeudaUSD = Number(cot.montoDeudaUSD) || 0;
        const montoDeudaBs = Number(cot.montoDeudaBs) || 0;
        const abonosCotizacion = abonosPorCotizacion.get(cot.id) || [];
        const montoAbonadoUSD = abonosCotizacion.length
            ? sumarAbonosUSD(abonosCotizacion)
            : Number(cot.montoPagadoUSD) || 0;
        const montoRestanteUSD = Math.max(0, round2(montoDeudaUSD - montoAbonadoUSD));

        totalBs = round2(totalBs + montoDeudaBs);
        totalUSD = round2(totalUSD + montoDeudaUSD);
        totalAbonadoUSD = round2(totalAbonadoUSD + montoAbonadoUSD);
        totalRestanteUSD = round2(totalRestanteUSD + montoRestanteUSD);

        const status = cot.estatus === 'Vencido' ? 'VENCIDA'
                     : montoAbonadoUSD > 0 ? 'CON ABONOS'
                     : 'PENDIENTE';

        return `
            <tr>
                <td style="${td} text-align: center;">${index + 1}</td>
                <td style="${td} font-family: monospace;">${e(cot.numeroFactura) || '-'}</td>
                <td style="${td} text-align: center;">${e(cot.observaciones) || '-'}</td>
                <td style="${td} text-align: center;">${status}</td>
                <td style="${td} text-align: center;">${formatFechaConAnio(cot.fechaEmision)}</td>
                <td style="${td} text-align: right; white-space: nowrap;">${montoDeudaBs ? formatBs(montoDeudaBs) : '-'}</td>
                <td style="${td} text-align: right; white-space: nowrap;">${formatUSD(montoDeudaUSD)}</td>
                <td style="${td} text-align: right; white-space: nowrap; color: #047857;">${formatUSD(montoAbonadoUSD)}</td>
                <td style="${td} text-align: right; white-space: nowrap; font-weight: bold;">${formatUSD(montoRestanteUSD)}</td>
            </tr>
            ${renderizarFilaDetalleAbonos(cot, abonosCotizacion, 9, td)}
        `;
    }).join('');

    const hoy = new Date();

    return `
        <div style="font-family: Arial, sans-serif; color: #000; width: 100%; max-width: 900px; margin: 0 auto; padding: 10px;">
            <table style="width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 10px; border: 1px solid #000;">
                <thead>
                    <tr>
                        <td colspan="9" style="${td} padding: 12px; background-color: #1e3a8a; color: #ffffff;">
                            <div style="display: flex; justify-content: space-between; align-items: center;">
                                <h2 style="margin: 0; font-size: 16px; font-weight: bold; text-transform: uppercase;">
                                    RESUMEN ${e(nombreCliente)} ${hoy.getFullYear()}
                                </h2>
                                <div style="font-size: 12px; text-align: right;">
                                    Fecha de Elaboración: <strong>${formatFechaConAnio(hoy)}</strong>
                                </div>
                            </div>
                        </td>
                    </tr>
                    <tr style="background-color: #f2f2f2; font-weight: bold; text-align: center;">
                        <th style="${td} width: 5%; background:#eff6ff; color:#1e3a8a;">ITEM</th>
                        <th style="${td} width: 12%; background:#eff6ff; color:#1e3a8a;">No. COTIZACION</th>
                        <th style="${td} width: 17%;">OBSERVACION</th>
                        <th style="${td} width: 9%; background:#eff6ff; color:#1e3a8a;">ESTADO</th>
                        <th style="${td} width: 11%; background:#eff6ff; color:#1e3a8a;">FECHA</th>
                        <th style="${td} width: 14%; text-align: right;">MONTO Bs</th>
                        <th style="${td} width: 14%; text-align: right;">MONTO $</th>
                        <th style="${td} width: 14%; text-align: right;">ABONOS $</th>
                        <th style="${td} width: 18%; text-align: right;">SALDO $</th>
                    </tr>
                </thead>
                <tbody>
                    ${filasCotizaciones || `<tr><td colspan="9" style="${td} padding: 18px; text-align: center; color:#6b7280;">Sin créditos pendientes para este cliente</td></tr>`}
                </tbody>
                <tfoot>
                    <tr style="font-weight: bold; background-color: #eff6ff;">
                        <td colspan="5" style="${td} text-align: right;">TOTALES:</td>
                        <td style="${td} text-align: right; white-space: nowrap;">${formatBs(totalBs)}</td>
                        <td style="${td} text-align: right; white-space: nowrap;">${formatUSD(totalUSD)}</td>
                        <td style="${td} text-align: right; white-space: nowrap; color:#047857;">${formatUSD(totalAbonadoUSD)}</td>
                        <td style="${td} text-align: right; white-space: nowrap;">${formatUSD(totalRestanteUSD)}</td>
                    </tr>
                </tfoot>
            </table>
        </div>
    `;
}

/* ========================== REPORTE MENSUAL =========================== */
// Formato "CONTROL DE CREDITOS MES"
export function renderizarReporteMensualHTML(nombreMes, cotizaciones = [], abonos = []) {
    const td = 'border: 1px solid #d1d5db; padding: 7px;';
    let totalBs = 0, totalUSD = 0, totalAbonado = 0, totalSaldo = 0;
    const abonosPorCotizacion = agruparAbonosPorCotizacion(abonos);

    const filas = cotizaciones.map(cot => {
        const deudaUSD = Number(cot.montoDeudaUSD) || 0;
        const abonosCotizacion = abonosPorCotizacion.get(cot.id) || [];
        const abonado = abonosCotizacion.length
            ? sumarAbonosUSD(abonosCotizacion)
            : Number(cot.montoPagadoUSD) || 0;
        const saldo = Math.max(0, round2(deudaUSD - abonado));
        totalBs = round2(totalBs + (Number(cot.montoDeudaBs) || 0));
        totalUSD = round2(totalUSD + deudaUSD);
        totalAbonado = round2(totalAbonado + abonado);
        totalSaldo = round2(totalSaldo + saldo);

        const situacion = cot.estatus === 'Vencido' ? 'Vencida' : abonado > 0 ? 'Con abonos' : 'Vigente';

        return `
            <tr>
                <td style="${td} font-family: monospace;">${e(cot.numeroFactura) || '-'}</td>
                <td style="${td} text-align: center;">${formatFechaConAnio(cot.fechaEmision)}</td>
                <td style="${td} text-align: center;">${cot.diasCredito || 5}</td>
                <td style="${td} text-align: center;">${formatFechaCorta(cot.fechaVencimiento)}</td>
                <td style="${td}">${e(cot.clienteNombre) || '-'}</td>
                <td style="${td} text-align: right; white-space: nowrap;">${cot.montoDeudaBs ? formatBs(cot.montoDeudaBs) : '-'}</td>
                <td style="${td} text-align: right; white-space: nowrap;">${formatUSD(deudaUSD)}</td>
                <td style="${td} text-align: right; white-space: nowrap; font-weight: bold; color:#047857;">${formatUSD(abonado)}</td>
                <td style="${td} text-align: right; white-space: nowrap; font-weight: bold; color:#b91c1c;">${formatUSD(saldo)}</td>
                <td style="${td} text-align: center;">${cot.diasVencidos > 0 ? `-${cot.diasVencidos}` : '-'}</td>
                <td style="${td} text-align: center;">${situacion}</td>
            </tr>
            ${renderizarFilaDetalleAbonos(cot, abonosCotizacion, 11, td)}
        `;
    }).join('');

    const fechaElaboracion = formatFechaConAnio(new Date());
    return `
        <div style="font-family: Arial, sans-serif; color: #000; width: 100%; padding: 10px;">
            <table style="width: 100%; border-collapse: collapse; font-size: 11px; border: 1px solid #000;">
                <thead>
                    <tr>
                        <td colspan="11" style="${td} padding: 12px; text-align: center; background-color: #1e3a8a; color:#ffffff;">
                            <div style="display:flex; justify-content:space-between; align-items:center; gap:12px;">
                                <h2 style="margin: 0; font-size: 16px; font-weight: bold; text-transform: uppercase;">
                                    CONTROL DE CRÉDITOS · ${e(nombreMes).toUpperCase()}
                                </h2>
                                <span style="font-size:10px; font-weight:normal;">Elaborado: ${fechaElaboracion}</span>
                            </div>
                        </td>
                    </tr>
                    <tr style="background-color: #eff6ff; color:#1e3a8a; font-weight: bold; text-align: center;">
                        <th style="${td}">No. FACTURA</th>
                        <th style="${td}">EMISION</th>
                        <th style="${td}">CREDITO</th>
                        <th style="${td}">VENCE</th>
                        <th style="${td}">CLIENTE</th>
                        <th style="${td}">DEUDA Bs</th>
                        <th style="${td}">DEUDA $</th>
                        <th style="${td}">ABONADO $</th>
                        <th style="${td}">SALDO $</th>
                        <th style="${td}">DIAS</th>
                        <th style="${td}">SITUACION</th>
                    </tr>
                </thead>
                <tbody>
                    ${filas || `<tr><td colspan="11" style="${td} padding: 18px; text-align: center; color:#6b7280;">No hay créditos pendientes para mostrar</td></tr>`}
                </tbody>
                <tfoot>
                    <tr style="font-weight: bold; background-color: #eff6ff;">
                        <td colspan="5" style="${td} text-align: right;">TOTALES:</td>
                        <td style="${td} text-align: right; white-space: nowrap;">${formatBs(totalBs)}</td>
                        <td style="${td} text-align: right; white-space: nowrap;">${formatUSD(totalUSD)}</td>
                        <td style="${td} text-align: right; white-space: nowrap; color:#047857;">${formatUSD(totalAbonado)}</td>
                        <td style="${td} text-align: right; white-space: nowrap; color:#b91c1c;">${formatUSD(totalSaldo)}</td>
                        <td colspan="2" style="${td}"></td>
                    </tr>
                </tfoot>
            </table>
        </div>
    `;
}

export function renderizarReportePagadasHTML(referencia, cotizaciones = [], abonos = []) {
    const td = 'border: 1px solid #d1d5db; padding: 7px;';
    let totalBs = 0;
    let totalUSD = 0;
    let totalAbonado = 0;
    const abonosPorCotizacion = agruparAbonosPorCotizacion(abonos);
    const filas = cotizaciones.map((cot) => {
        totalBs += Number(cot.montoDeudaBs) || 0;
        totalUSD += Number(cot.montoDeudaUSD) || 0;
        const pagos = abonosPorCotizacion.get(cot.id) || [];
        const abonado = pagos.length
            ? sumarAbonosUSD(pagos)
            : Number(cot.montoPagadoUSD) || 0;
        totalAbonado = round2(totalAbonado + abonado);
        return `
            <tr>
                <td style="${td} font-family: monospace;">${e(cot.numeroFactura) || '-'}</td>
                <td style="${td} text-align: center;">${formatFechaConAnio(cot.fechaEmision)}</td>
                <td style="${td}">${e(cot.clienteNombre) || '-'}</td>
                <td style="${td} text-align: right; white-space: nowrap;">${formatBs(cot.montoDeudaBs)}</td>
                <td style="${td} text-align: right; white-space: nowrap;">${formatUSD(cot.montoDeudaUSD)}</td>
                <td style="${td} text-align: right; white-space: nowrap;">${formatUSD(abonado)}</td>
                <td style="${td} text-align: right; white-space: nowrap;">${formatUSD(0)}</td>
                <td style="${td} text-align: center;">Pagada${cot.pagadaManual ? ' (marcada manualmente)' : ''}</td>
            </tr>
            ${renderizarFilaDetalleAbonos(cot, pagos, 8, td)}
        `;
    }).join('');

    const fechaElaboracion = formatFechaConAnio(new Date());
    return `
        <div style="font-family: Arial, sans-serif; color: #000; width: 100%; padding: 10px;">
            <table style="width: 100%; border-collapse: collapse; font-size: 11px; border: 1px solid #000;">
                <thead>
                    <tr>
                        <td colspan="8" style="${td} padding: 12px; text-align: center; background:#1e3a8a; color:#fff;">
                            <div style="display:flex; justify-content:space-between; align-items:center; gap:12px;">
                                <h2 style="margin: 0; font-size: 16px; font-weight: bold; text-transform: uppercase;">
                                    COTIZACIONES PAGADAS · ${e(referencia).toUpperCase()}
                                </h2>
                                <span style="font-size:10px; font-weight:normal;">Elaborado: ${fechaElaboracion}</span>
                            </div>
                        </td>
                    </tr>
                    <tr style="background-color: #eff6ff; color:#1e3a8a; font-weight: bold; text-align: center;">
                        <th style="${td}">No. FACTURA</th>
                        <th style="${td}">EMISION</th>
                        <th style="${td}">CLIENTE</th>
                        <th style="${td}">MONTO Bs</th>
                        <th style="${td}">MONTO $</th>
                        <th style="${td}">ABONOS $</th>
                        <th style="${td}">SALDO $</th>
                        <th style="${td}">ESTADO</th>
                    </tr>
                </thead>
                <tbody>
                    ${filas || `<tr><td colspan="8" style="${td} padding: 18px; text-align: center; color:#6b7280;">No hay cotizaciones pagadas</td></tr>`}
                </tbody>
                <tfoot>
                    <tr style="font-weight: bold; background-color: #eff6ff;">
                        <td colspan="3" style="${td} text-align: right;">TOTALES:</td>
                        <td style="${td} text-align: right; white-space: nowrap;">${formatBs(totalBs)}</td>
                        <td style="${td} text-align: right; white-space: nowrap;">${formatUSD(totalUSD)}</td>
                        <td style="${td} text-align: right; white-space: nowrap;">${formatUSD(totalAbonado)}</td>
                        <td style="${td} text-align: right; white-space: nowrap;">${formatUSD(0)}</td>
                        <td style="${td}"></td>
                    </tr>
                </tfoot>
            </table>
        </div>
    `;
}

export function renderizarReporteVencidasHTML(fechaCorte, cotizaciones = [], abonos = []) {
    const abonosPorCotizacion = agruparAbonosPorCotizacion(abonos);
    const clientes = new Map();
    let totalDeuda = 0;
    let totalAbonado = 0;
    let totalSaldo = 0;

    cotizaciones.forEach(cot => {
        const claveCliente = cot.clienteId || cot.clienteNombre || 'sin-cliente';
        const cliente = clientes.get(claveCliente) || {
            nombre: cot.clienteNombre || 'Cliente sin nombre',
            cotizaciones: [],
            deudaBs: 0,
            deudaUSD: 0,
            abonadoUSD: 0,
            saldoUSD: 0
        };
        const pagos = abonosPorCotizacion.get(cot.id) || [];
        const deudaUSD = Number(cot.montoDeudaUSD) || 0;
        const abonadoUSD = pagos.length
            ? sumarAbonosUSD(pagos)
            : Number(cot.montoPagadoUSD) || 0;
        const saldoUSD = Math.max(0, round2(deudaUSD - abonadoUSD));

        cliente.cotizaciones.push({ cot, pagos, deudaUSD, abonadoUSD, saldoUSD });
        cliente.deudaBs = round2(cliente.deudaBs + (Number(cot.montoDeudaBs) || 0));
        cliente.deudaUSD = round2(cliente.deudaUSD + deudaUSD);
        cliente.abonadoUSD = round2(cliente.abonadoUSD + abonadoUSD);
        cliente.saldoUSD = round2(cliente.saldoUSD + saldoUSD);
        clientes.set(claveCliente, cliente);

        totalDeuda = round2(totalDeuda + deudaUSD);
        totalAbonado = round2(totalAbonado + abonadoUSD);
        totalSaldo = round2(totalSaldo + saldoUSD);
    });

    const grupos = [...clientes.values()]
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
        .map(cliente => {
            const filas = cliente.cotizaciones
                .sort((a, b) => String(a.cot.fechaVencimiento || '').localeCompare(String(b.cot.fechaVencimiento || '')))
                .map(({ cot, pagos, deudaUSD, abonadoUSD, saldoUSD }) => `
                    <tr class="border-t border-gray-200">
                        <td class="px-3 py-3 font-mono font-semibold">${e(cot.numeroFactura) || '-'}</td>
                        <td class="px-3 py-3 whitespace-nowrap">${formatFechaConAnio(cot.fechaEmision)}</td>
                        <td class="px-3 py-3 whitespace-nowrap">${formatFechaConAnio(cot.fechaVencimiento)}</td>
                        <td class="px-3 py-3 text-center font-semibold text-red-700">${Number(cot.diasVencidos) || 0}</td>
                        <td class="px-3 py-3 text-right whitespace-nowrap">${formatBs(cot.montoDeudaBs)}</td>
                        <td class="px-3 py-3 text-right whitespace-nowrap">${formatUSD(deudaUSD)}</td>
                        <td class="px-3 py-3 text-right whitespace-nowrap text-emerald-700">${formatUSD(abonadoUSD)}</td>
                        <td class="px-3 py-3 text-right whitespace-nowrap font-bold text-red-700">${formatUSD(saldoUSD)}</td>
                    </tr>
                    ${renderizarFilaDetalleAbonos(cot, pagos, 8, 'border: 1px solid #e5e7eb;')}
                `).join('');

            return `
                <section class="mb-5 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
                    <div class="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 bg-gray-50 px-4 py-3">
                        <div>
                            <h3 class="font-bold text-gray-800">${e(cliente.nombre)}</h3>
                            <p class="text-xs text-gray-500">${cliente.cotizaciones.length} ${cliente.cotizaciones.length === 1 ? 'cotización vencida' : 'cotizaciones vencidas'}</p>
                        </div>
                        <div class="text-right">
                            <p class="text-xs text-gray-500">Saldo pendiente</p>
                            <p class="font-bold text-red-700">${formatUSD(cliente.saldoUSD)}</p>
                        </div>
                    </div>
                    <div class="overflow-x-auto">
                        <table class="min-w-full text-sm text-gray-700">
                            <thead class="bg-white text-xs uppercase tracking-wide text-gray-500">
                                <tr>
                                    <th class="px-3 py-3 text-left">Factura</th>
                                    <th class="px-3 py-3 text-left">Emisión</th>
                                    <th class="px-3 py-3 text-left">Vencimiento</th>
                                    <th class="px-3 py-3 text-center">Días vencida</th>
                                    <th class="px-3 py-3 text-right">Deuda Bs</th>
                                    <th class="px-3 py-3 text-right">Deuda USD</th>
                                    <th class="px-3 py-3 text-right">Abonado</th>
                                    <th class="px-3 py-3 text-right">Saldo USD</th>
                                </tr>
                            </thead>
                            <tbody>${filas}</tbody>
                            <tfoot class="border-t border-gray-200 bg-gray-50 font-semibold">
                                <tr>
                                    <td colspan="4" class="px-3 py-3 text-right">Total del cliente</td>
                                    <td class="px-3 py-3 text-right whitespace-nowrap">${formatBs(cliente.deudaBs)}</td>
                                    <td class="px-3 py-3 text-right whitespace-nowrap">${formatUSD(cliente.deudaUSD)}</td>
                                    <td class="px-3 py-3 text-right whitespace-nowrap text-emerald-700">${formatUSD(cliente.abonadoUSD)}</td>
                                    <td class="px-3 py-3 text-right whitespace-nowrap text-red-700">${formatUSD(cliente.saldoUSD)}</td>
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                </section>
            `;
        }).join('');

    return `
        <div class="space-y-4 p-3 sm:p-5">
            <header class="rounded-xl border border-red-100 bg-red-50 p-4 sm:p-5">
                <p class="text-xs font-bold uppercase tracking-wider text-red-700">Cartera vencida</p>
                <h2 class="mt-1 text-xl font-bold text-gray-900">Clientes con saldo vencido</h2>
                <p class="mt-1 text-sm text-gray-600">Corte al ${formatFechaConAnio(fechaCorte)}. Se excluyen cotizaciones pagadas y eliminadas.</p>
            </header>
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div class="rounded-xl border border-gray-200 bg-white p-4">
                    <p class="text-xs font-semibold uppercase text-gray-500">Clientes vencidos</p>
                    <p class="mt-1 text-2xl font-bold text-gray-900">${clientes.size}</p>
                </div>
                <div class="rounded-xl border border-gray-200 bg-white p-4">
                    <p class="text-xs font-semibold uppercase text-gray-500">Cotizaciones vencidas</p>
                    <p class="mt-1 text-2xl font-bold text-gray-900">${cotizaciones.length}</p>
                </div>
                <div class="rounded-xl border border-red-100 bg-white p-4">
                    <p class="text-xs font-semibold uppercase text-gray-500">Saldo total pendiente</p>
                    <p class="mt-1 text-2xl font-bold text-red-700">${formatUSD(totalSaldo)}</p>
                    <p class="mt-1 text-xs text-gray-500">Deuda ${formatUSD(totalDeuda)} · Abonado ${formatUSD(totalAbonado)}</p>
                </div>
            </div>
            ${grupos || '<div class="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-8 text-center text-sm text-gray-500">No hay clientes con cotizaciones vencidas pendientes de pago.</div>'}
        </div>
    `;
}