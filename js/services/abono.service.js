import { db } from '../config/firebase-config.js';
import {
    collection,
    doc,
    getDocs,
    query,
    where,
    runTransaction,
    serverTimestamp
} from 'firebase/firestore';
import { round2 } from '../utils/currencyUtils.js';
import { getHoy } from '../utils/dateUtils.js';
import { registrarAuditoriaEnTransaccion } from './audit.service.js';

function ordenarAbonos(abonos) {
    const clave = (abono) => String(
        abono.fechaAbono?.toDate
            ? abono.fechaAbono.toDate().toISOString()
            : (abono.fechaAbono || '')
    );
    return abonos.sort((a, b) => clave(a).localeCompare(clave(b)));
}

/**
 * Registra un abono. El monto SIEMPRE se aplica en USD.
 * Si el pago fue en Bs, se guarda además montoBs y la tasa usada (ya convertido a USD).
 */
export async function registrarAbono({ cotizacionId, clienteId, monto, montoBs = 0, tasaBCV = 0, metodo, fecha }) {
    const montoUSD = round2(monto);
    if (!(montoUSD > 0)) throw new Error('El monto debe ser mayor a cero');

    return await runTransaction(db, async (transaction) => {
        const cotRef = doc(db, 'cotizaciones', cotizacionId);
        const cotSnap = await transaction.get(cotRef);

        if (!cotSnap.exists() || cotSnap.data().activo === false) {
            throw new Error('Cotización no encontrada');
        }

        const cot = cotSnap.data();
        const deuda = round2(cot.montoDeudaUSD);
        const pagado = round2(cot.montoPagadoUSD);
        const saldo = round2(deuda - pagado);

        if (montoUSD > saldo + 0.01) {
            throw new Error(`El monto ($${montoUSD.toFixed(2)}) excede el saldo pendiente ($${saldo.toFixed(2)})`);
        }

        // Si liquida (con tolerancia de 1 centavo) se cierra exacto
        const liquida = Math.abs(saldo - montoUSD) <= 0.01;
        const montoAplicado = liquida ? saldo : montoUSD;
        const nuevoPagado = liquida ? deuda : round2(pagado + montoUSD);

        const abonoRef = doc(collection(db, 'abonos'));
        transaction.set(abonoRef, {
            cotizacionId,
            clienteId,
            montoUSD: montoAplicado,
            montoBs: round2(montoBs) || 0,
            tasaBCV: Number(tasaBCV) || 0,
            metodoPago: metodo,
            fechaAbono: fecha || getHoy(),   // 'YYYY-MM-DD'
            activo: true,
            createdAt: serverTimestamp()
        });

        transaction.update(cotRef, {
            montoPagadoUSD: nuevoPagado,
            updatedAt: serverTimestamp()
        });
        registrarAuditoriaEnTransaccion(transaction, {
            accion: 'registrar_abono',
            entidad: 'abono',
            entidadId: abonoRef.id,
            descripcion: `Registró un abono de $${montoAplicado.toFixed(2)} a la cotización ${cot.numeroFactura || ''}`,
            cambios: {
                cotizacionId,
                clienteId,
                montoUSD: montoAplicado,
                montoBs: round2(montoBs) || 0,
                tasaBCV: Number(tasaBCV) || 0,
                metodoPago: metodo,
                fechaAbono: fecha || getHoy()
            }
        });

        return {
            success: true,
            abonoId: abonoRef.id,
            nuevoSaldo: Math.max(0, round2(deuda - nuevoPagado))
        };
    });
}

// Anula un abono (eliminación lógica) y revierte el saldo de la cotización
export async function anularAbono(abonoId) {
    return await runTransaction(db, async (transaction) => {
        const abonoRef = doc(db, 'abonos', abonoId);
        const abonoSnap = await transaction.get(abonoRef);

        if (!abonoSnap.exists() || abonoSnap.data().activo === false) {
            throw new Error('El abono no existe o ya fue anulado');
        }

        const abono = abonoSnap.data();
        const monto = round2(abono.montoUSD ?? abono.montoAbonadoUSD ?? 0);

        const cotRef = doc(db, 'cotizaciones', abono.cotizacionId);
        const cotSnap = await transaction.get(cotRef);

        if (cotSnap.exists()) {
            const pagado = round2(cotSnap.data().montoPagadoUSD);
            transaction.update(cotRef, {
                montoPagadoUSD: Math.max(0, round2(pagado - monto)),
                updatedAt: serverTimestamp()
            });
        }

        transaction.update(abonoRef, { activo: false, anuladoAt: serverTimestamp() });
        registrarAuditoriaEnTransaccion(transaction, {
            accion: 'anular_abono',
            entidad: 'abono',
            entidadId: abonoId,
            descripcion: `Anuló un abono de $${monto.toFixed(2)}`,
            cambios: {
                cotizacionId: abono.cotizacionId,
                clienteId: abono.clienteId,
                montoUSD: monto,
                montoBs: Number(abono.montoBs) || 0,
                metodoPago: abono.metodoPago || '',
                fechaAbono: abono.fechaAbono || abono.fecha || ''
            }
        });
        return { success: true };
    });
}

export async function obtenerAbonosPorCliente(clienteId) {
    try {
        const snapshot = await getDocs(query(
            collection(db, 'abonos'),
            where('clienteId', '==', clienteId)
        ));

        const abonos = snapshot.docs
            .map(d => ({ id: d.id, ...d.data() }))
            .filter(a => a.activo !== false);

        return ordenarAbonos(abonos);
    } catch (error) {
        console.error("Error al obtener abonos por cliente:", error);
        return [];
    }
}

export async function obtenerAbonosPorCotizacion(cotizacionId) {
    const snapshot = await getDocs(query(
        collection(db, 'abonos'),
        where('cotizacionId', '==', cotizacionId)
    ));

    const abonos = snapshot.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(a => a.activo !== false);

    return ordenarAbonos(abonos);
}

export async function obtenerAbonosPorCotizaciones(cotizacionIds) {
    const ids = [...new Set(cotizacionIds)].filter(Boolean);
    if (!ids.length) return [];

    const lotes = [];
    for (let i = 0; i < ids.length; i += 30) {
        lotes.push(ids.slice(i, i + 30));
    }

    const snapshots = await Promise.all(lotes.map(lote => getDocs(query(
        collection(db, 'abonos'),
        where('cotizacionId', 'in', lote)
    ))));

    const abonos = snapshots.flatMap(snapshot => snapshot.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(a => a.activo !== false));

    return ordenarAbonos(abonos);
}