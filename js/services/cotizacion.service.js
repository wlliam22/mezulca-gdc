import { db } from '../config/firebase-config.js';
import {
    collection,
    getDocs,
    getDoc,
    query,
    where,
    onSnapshot,
    doc,
    serverTimestamp,
    runTransaction,
    writeBatch
} from 'firebase/firestore';
import { calcularDiasVencidos, getHoy, getMesActual, sumarDias } from '../utils/dateUtils.js';
import { round2 } from '../utils/currencyUtils.js';
import { obtenerTasaBCV } from './bcv.service.js';
import {
    registrarAuditoriaEnBatch,
    registrarAuditoriaEnTransaccion
} from './audit.service.js';

const COLLECTION_NAME = "cotizaciones";
export const DIAS_CREDITO = 5;

function normalizarNumeroFactura(numeroFactura) {
    return String(numeroFactura || '')
        .trim()
        .replace(/\s+/g, ' ')
        .toLocaleLowerCase('es');
}

async function existeNumeroFacturaActivo(numeroFactura) {
    const numeroNormalizado = normalizarNumeroFactura(numeroFactura);
    const snapshot = await getDocs(query(
        collection(db, COLLECTION_NAME),
        where("activo", "==", true)
    ));

    return snapshot.docs.some(docSnap =>
        normalizarNumeroFactura(docSnap.data().numeroFactura) === numeroNormalizado
    );
}

export function calcularEstatus(cot) {
    if (cot.pagadaManual) return "Pagado";
    const saldo = round2((Number(cot.montoDeudaUSD) || 0) - (Number(cot.montoPagadoUSD) || 0));
    if (saldo <= 0) return "Pagado";
    return calcularDiasVencidos(cot.fechaVencimiento) > 0 ? "Vencido" : "Vigente";
}

function createdAtMs(c) {
    const t = c.createdAt;
    if (!t) return Date.now(); // escritura local pendiente: va de primera
    if (typeof t.toMillis === 'function') return t.toMillis();
    return new Date(t).getTime() || 0;
}

function procesarCotizacionDoc(docSnap) {
    const data = docSnap.data();
    
    let deudaUSD = Number(data.montoDeudaUSD) || 0;
    const deudaBs = Number(data.montoDeudaBs) || 0;
    const tasa = Number(data.tasaBCV) || 0;
    const monedaOrigen = data.monedaOrigen ||
        (deudaUSD === 0 && deudaBs > 0 ? 'Bs' : 'USD');
    
    // 🔥 SI NO HAY USD PERO SÍ BS, CALCULAMOS EL USD
    if (deudaUSD === 0 && deudaBs > 0) {
        // Usamos la tasa de la cotización, o 40 como respaldo si no hay
        const tasaCalculo = tasa > 0 ? tasa : 40; 
        deudaUSD = deudaBs / tasaCalculo;
        deudaUSD = round2(deudaUSD);
    }

    const pagado = Number(data.montoPagadoUSD) || 0;
    const saldo = data.pagadaManual ? 0 : Math.max(0, round2(deudaUSD - pagado));
    
    // Recalculamos el estatus con el USD real
    const cotTemp = { ...data, montoDeudaUSD: deudaUSD };
    const estatus = calcularEstatus(cotTemp);

    return {
        id: docSnap.id,
        ...data,
        montoDeudaUSD: deudaUSD, // Sobrescribimos con el valor calculado
        montoDeudaBs: deudaBs,
        monedaOrigen,
        pagadaManual: data.pagadaManual === true,
        observaciones: data.observaciones || '',
        tasaBCV: tasa,
        saldoPendiente: saldo,
        estatus,
        diasVencidos: estatus === "Vencido" ? calcularDiasVencidos(data.fechaVencimiento) : 0
    };
}

/**
 * Crea una cotización.
 * - fechaEmision: 'YYYY-MM-DD'
 * - mesCorte = mes en que se CARGA (no el de emisión)
 */
export async function crearCotizacion(data) {
    const numeroFactura = (data.numeroFactura || '').trim();
    const montoUSDIngresado = round2(data.montoDeudaUSD);
    const montoBsManual = Number(data.montoDeudaBs) || 0;
    const monedaOrigen = data.monedaOrigen === 'Bs' ? 'Bs' : 'USD';

    if (!numeroFactura || !data.clienteId || !data.fechaEmision ||
        (monedaOrigen === 'USD' ? !(montoUSDIngresado > 0) : !(montoBsManual > 0))) {
        throw new Error('Faltan datos obligatorios de la cotización');
    }

    if (await existeNumeroFacturaActivo(numeroFactura)) {
        throw new Error(`Ya existe una cotización con el número ${numeroFactura}`);
    }

    const tasa = await obtenerTasaBCV();
    if (monedaOrigen === 'Bs' && !(tasa > 0)) {
        throw new Error('No se pudo obtener la tasa BCV para convertir el monto en Bs');
    }
    const montoUSD = monedaOrigen === 'Bs'
        ? round2(montoBsManual / tasa)
        : montoUSDIngresado;
    const montoBs = montoBsManual > 0 ? round2(montoBsManual) : round2(montoUSD * tasa);

    const docRef = doc(collection(db, COLLECTION_NAME));
    const cotizacion = {
        numeroFactura,
        clienteId: data.clienteId,
        clienteNombre: data.clienteNombre,
        fechaEmision: data.fechaEmision,                                   // 'YYYY-MM-DD'
        diasCredito: DIAS_CREDITO,
        fechaVencimiento: sumarDias(data.fechaEmision, DIAS_CREDITO),      // 'YYYY-MM-DD'
        montoDeudaUSD: montoUSD,
        montoDeudaBs: montoBs,
        monedaOrigen,
        tasaBCV: tasa,
        montoPagadoUSD: 0,
        pagadaManual: false,
        observaciones: (data.observaciones || '').trim(),
        fechaCarga: getHoy(),
        mesCorte: getMesActual(),
        activo: true,
        createdAt: serverTimestamp()
    };
    const batch = writeBatch(db);
    batch.set(docRef, cotizacion);
    registrarAuditoriaEnBatch(batch, {
        accion: 'crear',
        entidad: 'cotizacion',
        entidadId: docRef.id,
        descripcion: `Creó la cotización ${numeroFactura}`,
        cambios: {
            nuevo: {
                clienteNombre: data.clienteNombre,
                fechaEmision: data.fechaEmision,
                montoDeudaUSD: montoUSD,
                montoDeudaBs: montoBs,
                monedaOrigen,
                observaciones: cotizacion.observaciones
            }
        }
    });
    await batch.commit();

    return { id: docRef.id, success: true };
}

export async function actualizarCotizacion(cotizacionId, data) {
    const numeroFactura = (data.numeroFactura || '').trim();
    const fechaEmision = data.fechaEmision || '';
    const monedaOrigen = data.monedaOrigen === 'Bs' ? 'Bs' : 'USD';
    const montoUSDIngresado = round2(data.montoDeudaUSD);
    const montoBsManual = Number(data.montoDeudaBs) || 0;
    if (!numeroFactura || !fechaEmision) {
        throw new Error('Faltan datos obligatorios de la cotización');
    }

    const cotRef = doc(db, COLLECTION_NAME, cotizacionId);
    const [cotizacionInicial, activasSnap, abonosSnap] = await Promise.all([
        getDoc(cotRef),
        getDocs(query(
            collection(db, COLLECTION_NAME),
            where('activo', '==', true)
        )),
        getDocs(query(
            collection(db, 'abonos'),
            where('cotizacionId', '==', cotizacionId)
        ))
    ]);
    if (!cotizacionInicial.exists() || cotizacionInicial.data().activo === false) {
        throw new Error('La cotización no existe o está eliminada');
    }
    const datosIniciales = cotizacionInicial.data();
    const tieneAbonosIniciales = abonosSnap.docs.some(d => d.data().activo !== false) ||
        (Number(datosIniciales.montoPagadoUSD) || 0) > 0;
    const clienteId = data.clienteId || datosIniciales.clienteId || '';
    if (!clienteId) throw new Error('Selecciona un cliente para la cotización');
    const duplicada = activasSnap.docs.some(d =>
        d.id !== cotizacionId &&
        normalizarNumeroFactura(d.data().numeroFactura) === normalizarNumeroFactura(numeroFactura)
    );
    if (duplicada) throw new Error(`Ya existe una cotización con el número ${numeroFactura}`);

    const cambiosFinancierosSolicitados = (
        clienteId !== datosIniciales.clienteId ||
        fechaEmision !== datosIniciales.fechaEmision ||
        monedaOrigen !== (datosIniciales.monedaOrigen || 'USD') ||
        Math.abs(montoUSDIngresado - (Number(datosIniciales.montoDeudaUSD) || 0)) >= 0.01 ||
        Math.abs(montoBsManual - (Number(datosIniciales.montoDeudaBs) || 0)) >= 0.01
    );
    if (tieneAbonosIniciales && cambiosFinancierosSolicitados) {
        throw new Error('Esta cotización tiene abonos: no puedes cambiar el cliente, la fecha ni los montos.');
    }

    const cambioUSD = Math.abs(montoUSDIngresado - (Number(datosIniciales.montoDeudaUSD) || 0)) >= 0.01;
    const cambioBs = Math.abs(montoBsManual - (Number(datosIniciales.montoDeudaBs) || 0)) >= 0.01;
    const cambioMoneda = monedaOrigen !== (datosIniciales.monedaOrigen || 'USD');
    let tasa = Number(datosIniciales.tasaBCV) || 0;
    let montoUSD = Number(datosIniciales.montoDeudaUSD) || 0;
    let montoBs = Number(datosIniciales.montoDeudaBs) || 0;

    if (!tieneAbonosIniciales && cambiosFinancierosSolicitados) {
        const montoValido = monedaOrigen === 'Bs' ? montoBsManual > 0 : montoUSDIngresado > 0;
        if (!montoValido) throw new Error('El monto de la cotización debe ser mayor a cero');

        const requiereTasa = monedaOrigen === 'Bs' && (cambioBs || cambioMoneda) ||
            monedaOrigen === 'USD' && cambioUSD && !cambioBs;
        if (requiereTasa) {
            tasa = await obtenerTasaBCV();
            if (!(tasa > 0)) {
                throw new Error('No se pudo obtener la tasa BCV para actualizar la cotización');
            }
        }

        if (monedaOrigen === 'Bs') {
            montoBs = round2(montoBsManual);
            montoUSD = cambioBs || cambioMoneda
                ? round2(montoBs / tasa)
                : montoUSDIngresado;
        } else {
            montoUSD = montoUSDIngresado;
            montoBs = cambioBs
                ? round2(montoBsManual)
                : cambioUSD
                    ? round2(montoUSD * tasa)
                    : Number(datosIniciales.montoDeudaBs) || 0;
        }
    }

    await runTransaction(db, async transaction => {
        const cotSnap = await transaction.get(cotRef);
        if (!cotSnap.exists() || cotSnap.data().activo === false) {
            throw new Error('La cotización no existe o está eliminada');
        }
        const anterior = cotSnap.data();

        const tieneAbonos = tieneAbonosIniciales ||
            (Number(anterior.montoPagadoUSD) || 0) > (Number(datosIniciales.montoPagadoUSD) || 0);
        const cambioBloqueado = (
            cambiosFinancierosSolicitados &&
            (
                clienteId !== anterior.clienteId ||
                fechaEmision !== anterior.fechaEmision ||
                monedaOrigen !== (anterior.monedaOrigen || 'USD') ||
                Math.abs(montoUSDIngresado - (Number(anterior.montoDeudaUSD) || 0)) >= 0.01 ||
                Math.abs(montoBsManual - (Number(anterior.montoDeudaBs) || 0)) >= 0.01
            )
        );
        if (tieneAbonos && cambioBloqueado) {
            throw new Error('Esta cotización tiene abonos: no puedes cambiar el cliente, la fecha ni los montos.');
        }

        const cambios = {
            numeroFactura,
            observaciones: (data.observaciones || '').trim(),
            updatedAt: serverTimestamp()
        };
        if (!tieneAbonos) {
            Object.assign(cambios, {
                clienteId,
                clienteNombre: data.clienteNombre,
                fechaEmision,
                fechaVencimiento: sumarDias(fechaEmision, DIAS_CREDITO),
                montoDeudaUSD: montoUSD,
                montoDeudaBs: montoBs,
                monedaOrigen,
                tasaBCV: tasa || Number(anterior.tasaBCV) || 0
            });
        }
        transaction.update(cotRef, cambios);
        registrarAuditoriaEnTransaccion(transaction, {
            accion: 'editar',
            entidad: 'cotizacion',
            entidadId: cotizacionId,
            descripcion: `Editó la cotización ${numeroFactura}`,
            cambios: {
                anterior: {
                    numeroFactura: anterior.numeroFactura || '',
                    clienteId: anterior.clienteId || '',
                    clienteNombre: anterior.clienteNombre || '',
                    fechaEmision: anterior.fechaEmision || '',
                    montoDeudaUSD: Number(anterior.montoDeudaUSD) || 0,
                    montoDeudaBs: Number(anterior.montoDeudaBs) || 0,
                    observaciones: anterior.observaciones || ''
                },
                nuevo: {
                    numeroFactura,
                    clienteId: tieneAbonos ? anterior.clienteId : clienteId,
                    clienteNombre: tieneAbonos ? anterior.clienteNombre : data.clienteNombre,
                    fechaEmision: tieneAbonos ? anterior.fechaEmision : fechaEmision,
                    montoDeudaUSD: tieneAbonos ? Number(anterior.montoDeudaUSD) || 0 : montoUSD,
                    montoDeudaBs: tieneAbonos ? Number(anterior.montoDeudaBs) || 0 : montoBs,
                    observaciones: cambios.observaciones
                }
            }
        });
    });

    return { success: true };
}

// Las eliminaciones son lógicas; las ediciones validan pagos existentes.
export async function eliminarCotizacion(cotizacionId) {
    const cotRef = doc(db, COLLECTION_NAME, cotizacionId);
    await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(cotRef);
        if (!snapshot.exists() || snapshot.data().activo === false) {
            throw new Error('La cotización no existe o ya fue eliminada');
        }
        transaction.update(cotRef, {
            activo: false,
            eliminadoAt: serverTimestamp()
        });
        registrarAuditoriaEnTransaccion(transaction, {
            accion: 'eliminar',
            entidad: 'cotizacion',
            entidadId: cotizacionId,
            descripcion: `Eliminó la cotización ${snapshot.data().numeroFactura || ''}`
        });
    });
    return { success: true };
}

export async function restaurarCotizacion(cotizacionId) {
    const cotRef = doc(db, COLLECTION_NAME, cotizacionId);
    const activas = await getDocs(query(
        collection(db, COLLECTION_NAME),
        where('activo', '==', true)
    ));
    await runTransaction(db, async transaction => {
        const eliminada = await transaction.get(cotRef);
        if (!eliminada.exists() || eliminada.data().activo !== false) {
            throw new Error('La cotización eliminada no existe');
        }
        const numeroFactura = eliminada.data().numeroFactura;
        const duplicada = activas.docs.some(d =>
            normalizarNumeroFactura(d.data().numeroFactura) === normalizarNumeroFactura(numeroFactura)
        );
        if (duplicada) throw new Error(`Ya existe una cotización activa con el número ${numeroFactura}`);

        transaction.update(cotRef, {
            activo: true,
            restauradoAt: serverTimestamp()
        });
        registrarAuditoriaEnTransaccion(transaction, {
            accion: 'restaurar',
            entidad: 'cotizacion',
            entidadId: cotizacionId,
            descripcion: `Restauró la cotización ${numeroFactura || ''}`
        });
    });
    return { success: true };
}

export async function obtenerCotizacionesEliminadas() {
    const snapshot = await getDocs(query(
        collection(db, COLLECTION_NAME),
        where("activo", "==", false)
    ));
    const cotizaciones = snapshot.docs.map(procesarCotizacionDoc);
    cotizaciones.sort((a, b) => createdAtMs(b) - createdAtMs(a));
    return cotizaciones;
}

export async function actualizarPagoManual(cotizacionId, pagada) {
    const cotRef = doc(db, COLLECTION_NAME, cotizacionId);
    await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(cotRef);
        if (!snapshot.exists() || snapshot.data().activo === false) {
            throw new Error('La cotización no existe o está eliminada');
        }
        transaction.update(cotRef, {
            pagadaManual: Boolean(pagada),
            updatedAt: serverTimestamp()
        });
        registrarAuditoriaEnTransaccion(transaction, {
            accion: pagada ? 'marcar_pagada' : 'reabrir_pago',
            entidad: 'cotizacion',
            entidadId: cotizacionId,
            descripcion: `${pagada ? 'Marcó como pagada' : 'Restableció el saldo de'} la cotización ${snapshot.data().numeroFactura || ''}`
        });
    });
    return { success: true };
}

export function escucharCotizaciones(mes, callback) {
    // En lugar de filtrar en Firestore (que fallará con los datos viejos),
    // traemos todas y filtramos en JS.
    const q = query(
        collection(db, COLLECTION_NAME),
        where("activo", "==", true)
    );

    return onSnapshot(q, (snapshot) => {
        let cotizaciones = snapshot.docs.map(procesarCotizacionDoc);
        
        // Filtro inteligente: acepta mesCorte "2025-04", "ABRIL 2025", "ABRIL", etc.
        if (mes) {
            const [year, month] = mes.split('-'); // "2025", "04"
            const mesesTexto = ['ENERO','FEBRERO','MARZO','ABRIL','MAYO','JUNIO','JULIO','AGOSTO','SEPTIEMBRE','OCTUBRE','NOVIEMBRE','DICIEMBRE'];
            const nombreMes = mesesTexto[parseInt(month) - 1]; // "ABRIL"

            cotizaciones = cotizaciones.filter(c => {
                const mc = String(c.mesCorte || '').toUpperCase();
                // Si el mesCorte es "2025-04" (formato nuevo)
                if (mc === mes) return true;
                // Si el mesCorte es "ABRIL" (formato viejo Excel)
                if (mc === nombreMes) return true;
                // Si es "ABRIL 2025"
                if (mc.includes(nombreMes) && mc.includes(year)) return true;
                // Si no tiene mesCorte, lo mostramos en el mes actual basándonos en createdAt
                if (!mc && c.createdAt) {
                    const d = c.createdAt.toDate ? c.createdAt.toDate() : new Date(c.createdAt);
                    return d.getFullYear() === parseInt(year) && (d.getMonth() + 1) === parseInt(month);
                }
                return false;
            });
        }

        cotizaciones.sort((a, b) => createdAtMs(b) - createdAtMs(a));
        callback(cotizaciones);
    }, (error) => {
        console.error("Error al escuchar cotizaciones:", error);
    });
}

export async function obtenerCotizacionesPorMes(mes) {
    const snapshot = await getDocs(query(
        collection(db, COLLECTION_NAME),
        where("activo", "==", true)
    ));
    const lista = filtrarCotizacionesPorMes(snapshot.docs.map(procesarCotizacionDoc), mes);
    lista.sort((a, b) => createdAtMs(a) - createdAtMs(b));
    return lista;
}

export function filtrarCotizacionesPorMes(cotizaciones, mes) {
    if (!mes) return cotizaciones;
    const [year, month] = mes.split('-');
    const mesesTexto = ['ENERO','FEBRERO','MARZO','ABRIL','MAYO','JUNIO','JULIO','AGOSTO','SEPTIEMBRE','OCTUBRE','NOVIEMBRE','DICIEMBRE'];
    const nombreMes = mesesTexto[parseInt(month, 10) - 1];

    return cotizaciones.filter(c => {
        const mc = String(c.mesCorte || '').toUpperCase();
        if (mc === mes) return true;
        if (mc === nombreMes) {
            if (!c.createdAt) return true;
            const d = c.createdAt.toDate ? c.createdAt.toDate() : new Date(c.createdAt);
            return d.getFullYear() === Number(year) && d.getMonth() + 1 === Number(month);
        }
        if (mc.includes(nombreMes) && mc.includes(year)) return true;
        if (!mc && c.createdAt) {
            const d = c.createdAt.toDate ? c.createdAt.toDate() : new Date(c.createdAt);
            return d.getFullYear() === Number(year) && d.getMonth() + 1 === Number(month);
        }
        return false;
    });
}

export async function obtenerCotizacionesActivas() {
    const snapshot = await getDocs(query(
        collection(db, COLLECTION_NAME),
        where("activo", "==", true)
    ));
    const lista = snapshot.docs.map(procesarCotizacionDoc);
    lista.sort((a, b) => createdAtMs(a) - createdAtMs(b));
    return lista;
}

export async function obtenerCotizacionesPorCliente(clienteId) {
    try {
        const snapshot = await getDocs(query(
            collection(db, COLLECTION_NAME),
            where("activo", "==", true),
            where("clienteId", "==", clienteId)
        ));
        const lista = snapshot.docs.map(procesarCotizacionDoc);
        lista.sort((a, b) => createdAtMs(a) - createdAtMs(b));
        return lista;
    } catch (error) {
        console.error("Error al obtener cotizaciones por cliente:", error);
        return [];
    }
}