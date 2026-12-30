export function filtrarCotizacionesVencidas(cotizaciones, moneda = '') {
    return cotizaciones.filter(cotizacion =>
        cotizacion.activo !== false &&
        cotizacion.estatus === 'Vencido' &&
        Number(cotizacion.diasVencidos) > 0 &&
        Number(cotizacion.saldoPendiente) > 0 &&
        (!moneda || (cotizacion.monedaOrigen || 'USD') === moneda)
    );
}
