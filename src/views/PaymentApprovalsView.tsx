"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { LoadingScreen } from '@/components/LoadingScreen';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { DataService } from '@/services/DataService';
import { FinancialService } from '@/services/FinancialService';
import { useAuth } from '@/contexts/AuthContext';
import { formatCurrency } from '@/lib/utils';
import { PAYMENT_STATUS_LABELS, PAYMENT_STATUS_COLORS } from '@/models/Payment';
import { ExpenseRequest, CATEGORY_LABELS } from '@/models/FinancialTransaction';
import { toast } from 'sonner';
import { CheckCircle, XCircle, Clock, AlertTriangle, ArrowDownCircle } from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

export const PaymentApprovalsView = () => {
    const { business, hasPermission } = useAuth();
    const [pendingPayments, setPendingPayments] = useState<any[]>([]);
    const [pendingExpenses, setPendingExpenses] = useState<ExpenseRequest[]>([]);
    const [loading, setLoading] = useState(true);
    const [processingKey, setProcessingKey] = useState<string | null>(null);
    const [denyTarget, setDenyTarget] = useState<{ kind: 'payment'; id: number } | { kind: 'expense'; id: string } | null>(null);

    const loadPendingItems = useCallback(async () => {
        setLoading(true);
        try {
            const [paymentsData, expensesData] = await Promise.all([
                DataService.getPendingPayments(),
                business?.id ? FinancialService.getPendingExpenseRequests(business.id) : Promise.resolve([]),
            ]);
            setPendingPayments(paymentsData);
            setPendingExpenses(expensesData);
        } catch (error) {
            console.error('Error loading pending approvals:', error);
            toast.error('Error al cargar aprobaciones pendientes');
        } finally {
            setLoading(false);
        }
    }, [business?.id]);

    useEffect(() => {
        loadPendingItems();
    }, [loadPendingItems]);

    const handleApprovePayment = async (paymentId: number, amount: number) => {
        setProcessingKey(`payment-${paymentId}`);
        try {
            await DataService.approvePayment(paymentId);
            
            // Record as financial income
            if (business?.id) {
                try {
                    await FinancialService.recordPaymentIncome(
                        business.id, 
                        amount, 
                        paymentId.toString()
                    );
                } catch (e) {
                    console.error('Error recording income:', e);
                }
            }
            
            toast.success('Pago aprobado exitosamente');
            loadPendingItems();
        } catch (error) {
            toast.error('Error al aprobar el pago');
            console.error(error);
        } finally {
            setProcessingKey(null);
        }
    };

    const handleApproveExpense = async (expenseId: string) => {
        setProcessingKey(`expense-${expenseId}`);
        try {
            await FinancialService.approveExpenseRequest(expenseId);
            toast.success('Egreso aprobado y descontado del balance');
            loadPendingItems();
        } catch (error) {
            toast.error('Error al aprobar el egreso');
            console.error(error);
        } finally {
            setProcessingKey(null);
        }
    };

    const handleConfirmDeny = async () => {
        if (!denyTarget) return;
        const targetKey = `${denyTarget.kind}-${denyTarget.id}`;
        setProcessingKey(targetKey);
        try {
            if (denyTarget.kind === 'payment') {
                await DataService.denyPayment(denyTarget.id);
                toast.success('Pago denegado');
            } else {
                await FinancialService.denyExpenseRequest(denyTarget.id);
                toast.success('Egreso denegado');
            }
            loadPendingItems();
        } catch (error) {
            toast.error(denyTarget.kind === 'payment' ? 'Error al denegar el pago' : 'Error al denegar el egreso');
            console.error(error);
        } finally {
            setProcessingKey(null);
            setDenyTarget(null);
        }
    };

    if (!hasPermission('can_approve_payments')) {
        return (
            <Card>
                <CardContent className="py-8 text-center text-muted-foreground">
                    <AlertTriangle className="h-8 w-8 mx-auto mb-2 text-yellow-500" />
                    No tienes permisos para aprobar pagos o egresos.
                </CardContent>
            </Card>
        );
    }

    const totalPending = pendingPayments.length + pendingExpenses.length;

    return (
        <div className="space-y-4 md:space-y-6 max-w-5xl mx-auto">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <div>
                    <h2 className="text-2xl md:text-3xl font-bold tracking-tight">Aprobaciones</h2>
                    <p className="text-muted-foreground">
                        {pendingPayments.length} pago(s) y {pendingExpenses.length} egreso(s) pendiente(s) de aprobación
                    </p>
                </div>
                <Button variant="outline" onClick={loadPendingItems} disabled={loading}>
                    Actualizar
                </Button>
            </div>

            {loading ? (
                <LoadingScreen message="Cargando aprobaciones pendientes..." inline />
            ) : totalPending === 0 ? (
                <Card>
                    <CardContent className="py-12 text-center">
                        <CheckCircle className="h-12 w-12 mx-auto mb-4 text-green-500 opacity-50" />
                        <p className="text-lg font-medium text-muted-foreground">
                            No hay pagos ni egresos pendientes de aprobación
                        </p>
                        <p className="text-sm text-muted-foreground mt-1">
                            Todas las solicitudes han sido procesadas.
                        </p>
                    </CardContent>
                </Card>
            ) : (
                <div className="space-y-6">
                    {pendingPayments.length > 0 && (
                        <div className="space-y-4">
                            <h3 className="text-lg font-semibold">Pagos Pendientes ({pendingPayments.length})</h3>
                            {pendingPayments.map((payment) => {
                                const plan = payment.installment_plans;
                                const vehicle = plan?.vehicles;
                                const customer = vehicle?.customers;
                                const isProcessing = processingKey === `payment-${payment.id}`;

                                return (
                                    <Card key={payment.id} className="border-yellow-200">
                                        <CardContent className="pt-6">
                                            <div className="flex flex-col md:flex-row justify-between gap-4">
                                                <div className="flex-1 space-y-2">
                                                    <div className="flex items-center gap-3">
                                                        <Clock className="h-5 w-5 text-yellow-500" />
                                                        <span className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium border ${PAYMENT_STATUS_COLORS['PENDIENTE']}`}>
                                                            {PAYMENT_STATUS_LABELS['PENDIENTE']}
                                                        </span>
                                                        <span className="text-sm text-muted-foreground">
                                                            {new Date(payment.payment_date).toLocaleString('es-CO')}
                                                        </span>
                                                    </div>
                                                    
                                                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4 mt-3">
                                                        <div>
                                                            <p className="text-xs text-muted-foreground">Cliente</p>
                                                            <p className="font-medium">
                                                                {customer?.first_name} {customer?.last_name}
                                                            </p>
                                                        </div>
                                                        <div>
                                                            <p className="text-xs text-muted-foreground">Vehículo</p>
                                                            <p className="font-medium">
                                                                {vehicle?.plate} - {vehicle?.model}
                                                            </p>
                                                        </div>
                                                        <div>
                                                            <p className="text-xs text-muted-foreground">Monto</p>
                                                            <p className="font-bold text-lg">${formatCurrency(payment.amount)}</p>
                                                        </div>
                                                        <div>
                                                            <p className="text-xs text-muted-foreground">Registrado por</p>
                                                            <p className="font-medium">{payment.created_by_name || 'N/A'}</p>
                                                        </div>
                                                    </div>
                                                    
                                                    {payment.note && (
                                                        <div className="mt-2 p-2 bg-muted rounded text-sm">
                                                            <span className="text-muted-foreground">Nota: </span>
                                                            {payment.note}
                                                        </div>
                                                    )}
                                                </div>
                                                
                                                <div className="flex md:flex-col gap-2 items-center md:items-end justify-end">
                                                    <Button 
                                                        onClick={() => handleApprovePayment(payment.id, payment.amount)}
                                                        disabled={isProcessing}
                                                        className="bg-green-600 hover:bg-green-700"
                                                    >
                                                        <CheckCircle className="h-4 w-4 mr-2" />
                                                        Aprobar
                                                    </Button>
                                                    <Button 
                                                        variant="destructive"
                                                        onClick={() => setDenyTarget({ kind: 'payment', id: payment.id })}
                                                        disabled={isProcessing}
                                                    >
                                                        <XCircle className="h-4 w-4 mr-2" />
                                                        Denegar
                                                    </Button>
                                                </div>
                                            </div>
                                        </CardContent>
                                    </Card>
                                );
                            })}
                        </div>
                    )}

                    {pendingExpenses.length > 0 && (
                        <div className="space-y-4">
                            <h3 className="text-lg font-semibold">Egresos Pendientes ({pendingExpenses.length})</h3>
                            {pendingExpenses.map((expense) => {
                                const isProcessing = processingKey === `expense-${expense.id}`;

                                return (
                                    <Card key={expense.id} className="border-orange-200">
                                        <CardContent className="pt-6">
                                            <div className="flex flex-col md:flex-row justify-between gap-4">
                                                <div className="flex-1 space-y-2">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <ArrowDownCircle className="h-5 w-5 text-red-500" />
                                                        <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-red-50 text-red-700 border border-red-200">
                                                            Egreso
                                                        </span>
                                                        <span className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium border ${PAYMENT_STATUS_COLORS['PENDIENTE']}`}>
                                                            {PAYMENT_STATUS_LABELS['PENDIENTE']}
                                                        </span>
                                                        <span className="text-sm text-muted-foreground">
                                                            {new Date(expense.transaction_date).toLocaleDateString('es-CO')}
                                                        </span>
                                                    </div>

                                                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4 mt-3">
                                                        <div>
                                                            <p className="text-xs text-muted-foreground">Categoría</p>
                                                            <p className="font-medium">
                                                                {CATEGORY_LABELS[expense.category] || expense.category}
                                                            </p>
                                                        </div>
                                                        <div>
                                                            <p className="text-xs text-muted-foreground">Descripción</p>
                                                            <p className="font-medium">
                                                                {expense.description || '-'}
                                                            </p>
                                                        </div>
                                                        <div>
                                                            <p className="text-xs text-muted-foreground">Monto</p>
                                                            <p className="font-bold text-lg text-red-600">-${formatCurrency(expense.amount)}</p>
                                                        </div>
                                                        <div>
                                                            <p className="text-xs text-muted-foreground">Registrado por</p>
                                                            <p className="font-medium">{expense.created_by_name || 'N/A'}</p>
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="flex md:flex-col gap-2 items-center md:items-end justify-end">
                                                    <Button
                                                        onClick={() => handleApproveExpense(expense.id)}
                                                        disabled={isProcessing}
                                                        className="bg-green-600 hover:bg-green-700"
                                                    >
                                                        <CheckCircle className="h-4 w-4 mr-2" />
                                                        Aprobar
                                                    </Button>
                                                    <Button
                                                        variant="destructive"
                                                        onClick={() => setDenyTarget({ kind: 'expense', id: expense.id })}
                                                        disabled={isProcessing}
                                                    >
                                                        <XCircle className="h-4 w-4 mr-2" />
                                                        Denegar
                                                    </Button>
                                                </div>
                                            </div>
                                        </CardContent>
                                    </Card>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            <ConfirmDialog
                open={denyTarget !== null}
                onOpenChange={(open) => !open && setDenyTarget(null)}
                title={denyTarget?.kind === 'expense' ? 'Denegar Egreso' : 'Denegar Pago'}
                description={
                    denyTarget?.kind === 'expense'
                        ? '¿Está seguro de denegar este egreso? No se descontará del balance y esta acción no se puede deshacer.'
                        : '¿Está seguro de denegar este pago? Esta acción no se puede deshacer.'
                }
                confirmLabel={denyTarget?.kind === 'expense' ? 'Denegar Egreso' : 'Denegar Pago'}
                variant="warning"
                onConfirm={handleConfirmDeny}
                loading={processingKey !== null}
            />
        </div>
    );
};
