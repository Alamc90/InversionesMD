"use client";

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FinancialService } from '@/services/FinancialService';
import { useAuth } from '@/contexts/AuthContext';
import { FinancialSummary, FinancialTransaction, ExpenseRequest, ReportPeriod, TransactionTypeFilter, CATEGORY_LABELS, EXPENSE_CATEGORIES, TransactionCategory } from '@/models/FinancialTransaction';
import { formatCurrency, parseCurrency } from '@/lib/utils';
import { toast } from 'sonner';
import { 
    TrendingUp, TrendingDown, DollarSign, Plus, Trash2,
    ArrowUpCircle, ArrowDownCircle, Calendar, Wallet, PiggyBank,
    RefreshCw, Clock
} from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

const getLocalDateString = (date: Date = new Date()): string => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

const parseLocalDate = (dateStr: string): Date => {
    const [year, month, day] = dateStr.split('-').map(Number);
    return new Date(year, month - 1, day);
};

export const FinancialDashboardView = () => {
    const { business, hasPermission } = useAuth();
    const canAutoApprove = hasPermission('can_approve_payments');
    const [period, setPeriod] = useState<ReportPeriod>('mensual');
    const [selectedDate, setSelectedDate] = useState<string>(() => getLocalDateString());
    const [transactionFilter, setTransactionFilter] = useState<TransactionTypeFilter>('TODAS');
    const dateInputRef = useRef<HTMLInputElement>(null);
    const [summary, setSummary] = useState<FinancialSummary>({
        totalIncome: 0,
        totalExpenses: 0,
        adjustments: 0,
        profit: 0,
        balance: 0,
        transactions: [],
    });
    const [pendingExpenses, setPendingExpenses] = useState<ExpenseRequest[]>([]);
    const [globalBalance, setGlobalBalance] = useState<number>(0);
    const [loading, setLoading] = useState(true);
    const [showAddExpense, setShowAddExpense] = useState(false);
    const [showAddCash, setShowAddCash] = useState(false);
    const [submittingExpense, setSubmittingExpense] = useState(false);
    
    // Expense form
    const [expenseCategory, setExpenseCategory] = useState<TransactionCategory>('COMPRA_VEHICULO');
    const [expenseAmount, setExpenseAmount] = useState(0);
    const [expenseDescription, setExpenseDescription] = useState('');
    const [expenseDate, setExpenseDate] = useState(() => getLocalDateString());

    // Add cash form
    const [cashAmount, setCashAmount] = useState(0);
    const [cashDescription, setCashDescription] = useState('');
    const [cashDate, setCashDate] = useState(() => getLocalDateString());
    const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

    const loadSummary = useCallback(async () => {
        if (!business?.id) return;
        setLoading(true);
        try {
            const referenceDate = parseLocalDate(selectedDate);
            const [data, totalBal, pendingReqs] = await Promise.all([
                FinancialService.getFinancialSummary(business.id, period, referenceDate),
                FinancialService.getGlobalBalance(business.id),
                FinancialService.getPendingExpenseRequests(business.id),
            ]);
            setSummary(data);
            setGlobalBalance(totalBal);
            setPendingExpenses(pendingReqs);
        } catch (error) {
            console.error('Error loading summary:', error);
            toast.error('Error al cargar el balance');
        } finally {
            setLoading(false);
        }
    }, [business?.id, period, selectedDate]);

    useEffect(() => {
        if (business?.id) {
            loadSummary();
        }
    }, [loadSummary, business?.id]);

    const handleAddExpense = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!business?.id || expenseAmount <= 0 || submittingExpense) return;

        setSubmittingExpense(true);
        try {
            const txDateIso = new Date(expenseDate + 'T12:00:00').toISOString();
            if (canAutoApprove) {
                await FinancialService.createTransaction({
                    business_id: business.id,
                    type: 'EGRESO',
                    category: expenseCategory,
                    amount: expenseAmount,
                    description: expenseDescription,
                    transaction_date: txDateIso,
                });
                toast.success('Egreso registrado');
            } else {
                await FinancialService.createExpenseRequest({
                    business_id: business.id,
                    category: expenseCategory,
                    amount: expenseAmount,
                    description: expenseDescription,
                    transaction_date: txDateIso,
                });
                toast.success('Egreso registrado como PENDIENTE. Requiere aprobación de un administrador.');
            }
            setShowAddExpense(false);
            setExpenseAmount(0);
            setExpenseDescription('');
            setExpenseCategory('COMPRA_VEHICULO');
            loadSummary();
        } catch (error: any) {
            toast.error(error?.message || 'Error al registrar egreso');
        } finally {
            setSubmittingExpense(false);
        }
    };

    const handleAddCash = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!business?.id || cashAmount <= 0) return;

        try {
            await FinancialService.createTransaction({
                business_id: business.id,
                type: 'INGRESO',
                category: 'AJUSTE_CAJA',
                amount: cashAmount,
                description: cashDescription || 'Ajuste de caja',
                transaction_date: new Date(cashDate + 'T12:00:00').toISOString(),
            });
            toast.success('Dinero agregado al balance');
            setShowAddCash(false);
            setCashAmount(0);
            setCashDescription('');
            loadSummary();
        } catch (error) {
            toast.error('Error al registrar ajuste');
        }
    };

    const handleDeleteTransaction = async (id: string) => {
        try {
            await FinancialService.deleteTransaction(id);
            toast.success('Transacción eliminada');
            setDeleteTarget(null);
            loadSummary();
        } catch (error) {
            toast.error('Error al eliminar');
        }
    };

    const formattedSelectedDate = parseLocalDate(selectedDate).toLocaleDateString('es-CO', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
    });

    const periodLabel = (p: ReportPeriod) => {
        const isToday = selectedDate === getLocalDateString();
        const refDate = parseLocalDate(selectedDate);
        switch (p) {
            case 'diario':
                return isToday ? 'Hoy' : refDate.toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' });
            case 'semanal': {
                if (isToday) return 'Esta Semana';
                const { startDate, endDate } = FinancialService.getDateRange('semanal', refDate);
                return `${startDate.toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })} - ${endDate.toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })}`;
            }
            case 'mensual':
                return isToday ? 'Este Mes' : refDate.toLocaleDateString('es-CO', { month: 'long', year: 'numeric' });
        }
    };

    const filteredTransactions = summary.transactions.filter((t) => {
        if (transactionFilter === 'TODAS') return true;
        return t.type === transactionFilter;
    });

    return (
        <div className="space-y-4 md:space-y-6 max-w-6xl mx-auto">
            <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
                <div className="flex flex-col sm:flex-row sm:items-center gap-4 flex-wrap">
                    <div>
                        <h2 className="text-2xl md:text-3xl font-bold tracking-tight">Balance Financiero</h2>
                        <p className="text-muted-foreground">Resumen de ingresos, egresos y ganancias</p>
                    </div>

                    {/* Stockwear-style Balance Pill & Refresh Button */}
                    <div className="flex items-center gap-2">
                        <Button 
                            type="button"
                            variant="outline" 
                            size="icon" 
                            onClick={() => loadSummary()} 
                            disabled={loading}
                            className="h-12 w-12 rounded-2xl bg-card border shadow-sm hover:bg-muted shrink-0 transition-colors" 
                            title="Actualizar balance"
                        >
                            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin text-muted-foreground' : 'text-foreground'}`} />
                        </Button>

                        <div className="flex items-center gap-3.5 px-5 py-2.5 bg-card border rounded-[22px] shadow-sm">
                            <Wallet className="h-6 w-6 text-emerald-600 shrink-0" />
                            <div className="flex flex-col justify-center">
                                <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase leading-tight mb-1">
                                    BALANCE
                                </span>
                                <span className={`text-lg md:text-xl font-bold tracking-tight leading-tight ${globalBalance >= 0 ? 'text-foreground' : 'text-orange-600'}`}>
                                    $ {loading ? '...' : formatCurrency(globalBalance)}
                                </span>
                            </div>
                        </div>
                    </div>
                </div>

                <div className="flex flex-wrap gap-2 items-center w-full sm:w-auto">
                    <Select value={period} onValueChange={(v: ReportPeriod) => setPeriod(v)}>
                        <SelectTrigger className="w-[140px] rounded-xl bg-background shadow-sm">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="rounded-xl">
                            <SelectItem value="diario">Diario</SelectItem>
                            <SelectItem value="semanal">Semanal</SelectItem>
                            <SelectItem value="mensual">Mensual</SelectItem>
                        </SelectContent>
                    </Select>

                    <div
                        onClick={() => dateInputRef.current?.showPicker?.()}
                        className="relative flex items-center gap-2.5 h-10 px-4 rounded-xl border border-input bg-background text-sm font-medium shadow-sm hover:bg-muted/50 transition-colors cursor-pointer select-none"
                    >
                        <Calendar className="h-4 w-4 text-foreground shrink-0" />
                        <span className="whitespace-nowrap">{formattedSelectedDate}</span>
                        <input
                            ref={dateInputRef}
                            type="date"
                            value={selectedDate}
                            onChange={(e) => {
                                if (e.target.value) setSelectedDate(e.target.value);
                            }}
                            aria-label="Seleccionar fecha"
                            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        />
                    </div>
                </div>
            </div>

            {/* Summary Cards */}
            <div className="grid gap-3 md:gap-4 grid-cols-2 sm:grid-cols-4">
                <Card className="border-green-200">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Ingresos</CardTitle>
                        <ArrowUpCircle className="h-5 w-5 text-green-500" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-xl sm:text-2xl font-bold text-green-600">
                            ${loading ? '...' : formatCurrency(summary.totalIncome)}
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">{periodLabel(period)}</p>
                    </CardContent>
                </Card>

                <Card className="border-red-200">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Egresos</CardTitle>
                        <ArrowDownCircle className="h-5 w-5 text-red-500" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-xl sm:text-2xl font-bold text-red-600">
                            ${loading ? '...' : formatCurrency(summary.totalExpenses)}
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">{periodLabel(period)}</p>
                    </CardContent>
                </Card>

                {summary.adjustments > 0 && (
                    <Card className="border-purple-200">
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-sm font-medium">Ajustes de Caja</CardTitle>
                            <PiggyBank className="h-5 w-5 text-purple-500" />
                        </CardHeader>
                        <CardContent>
                            <div className="text-xl sm:text-2xl font-bold text-purple-600">
                                ${loading ? '...' : formatCurrency(summary.adjustments)}
                            </div>
                            <p className="text-xs text-muted-foreground mt-1">Dinero agregado</p>
                        </CardContent>
                    </Card>
                )}

                <Card className={summary.balance >= 0 ? "border-blue-200" : "border-orange-200"}>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Balance</CardTitle>
                        <Wallet className="h-5 w-5 text-blue-500" />
                    </CardHeader>
                    <CardContent>
                        <div className={`text-xl sm:text-2xl font-bold ${summary.balance >= 0 ? 'text-blue-600' : 'text-orange-600'}`}>
                            ${loading ? '...' : formatCurrency(Math.abs(summary.balance))}
                            {summary.balance < 0 && <span className="text-sm font-normal ml-1">(déficit)</span>}
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">{periodLabel(period)}</p>
                    </CardContent>
                </Card>
            </div>

            {/* Actions */}
            <div className="flex gap-2 flex-wrap">
                <Button onClick={() => setShowAddCash(true)} variant="default">
                    <Wallet className="h-4 w-4 mr-2" />
                    Agregar Dinero
                </Button>
                <Button onClick={() => setShowAddExpense(true)} variant="outline">
                    <Plus className="h-4 w-4 mr-2" />
                    Registrar Egreso
                </Button>
            </div>

            {/* Transactions Filter Segmented Control */}
            <div className="grid grid-cols-3 p-1 bg-muted rounded-2xl">
                {([
                    { value: 'TODAS', label: 'Todas las transacciones' },
                    { value: 'INGRESO', label: 'Ingresos' },
                    { value: 'EGRESO', label: 'Egresos' },
                ] as const).map((tab) => {
                    const isActive = transactionFilter === tab.value;
                    return (
                        <button
                            key={tab.value}
                            type="button"
                            onClick={() => setTransactionFilter(tab.value)}
                            className={`py-2 px-3 rounded-xl text-xs sm:text-sm font-medium transition-all truncate ${
                                isActive
                                    ? 'bg-background text-foreground shadow-sm'
                                    : 'text-muted-foreground hover:text-foreground'
                            }`}
                        >
                            {tab.label}
                        </button>
                    );
                })}
            </div>

            {/* Transactions Table */}
            <Card>
                <CardHeader>
                    <CardTitle>Transacciones - {periodLabel(period)}</CardTitle>
                    <CardDescription>
                        {filteredTransactions.length} transacción(es) encontrada(s)
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <div className="border rounded-md max-h-[500px] overflow-auto">
                        <Table className="min-w-[600px]">
                            <TableHeader className="sticky top-0 bg-background z-10">
                                <TableRow>
                                    <TableHead className="text-xs sm:text-sm">Fecha</TableHead>
                                    <TableHead className="text-xs sm:text-sm">Tipo</TableHead>
                                    <TableHead className="text-xs sm:text-sm">Categoría</TableHead>
                                    <TableHead className="text-xs sm:text-sm hidden sm:table-cell">Descripción</TableHead>
                                    <TableHead className="text-xs sm:text-sm text-right">Monto</TableHead>
                                    <TableHead className="w-[40px]"></TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {filteredTransactions.map((t) => (
                                    <TableRow key={t.id}>
                                        <TableCell className="text-sm">
                                            {new Date(t.transaction_date!).toLocaleDateString('es-CO')}
                                        </TableCell>
                                        <TableCell>
                                            <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-full ${
                                                t.category === 'AJUSTE_CAJA'
                                                    ? 'bg-purple-50 text-purple-700'
                                                    : t.type === 'INGRESO' 
                                                        ? 'bg-green-50 text-green-700' 
                                                        : 'bg-red-50 text-red-700'
                                            }`}>
                                                {t.category === 'AJUSTE_CAJA'
                                                    ? <PiggyBank className="h-3 w-3" />
                                                    : t.type === 'INGRESO' 
                                                        ? <ArrowUpCircle className="h-3 w-3" /> 
                                                        : <ArrowDownCircle className="h-3 w-3" />
                                                }
                                                {t.category === 'AJUSTE_CAJA' ? 'Ajuste' : t.type === 'INGRESO' ? 'Ingreso' : 'Egreso'}
                                            </span>
                                        </TableCell>
                                        <TableCell className="text-sm">
                                            {CATEGORY_LABELS[t.category as TransactionCategory] || t.category}
                                        </TableCell>
                                        <TableCell className="text-sm max-w-[200px] truncate hidden sm:table-cell">
                                            {t.description || '-'}
                                        </TableCell>
                                        <TableCell className={`text-right font-medium ${
                                            t.category === 'AJUSTE_CAJA' ? 'text-purple-600' :
                                            t.type === 'INGRESO' ? 'text-green-600' : 'text-red-600'
                                        }`}>
                                            {t.type === 'INGRESO' ? '+' : '-'}{formatCurrency(t.amount)}
                                        </TableCell>
                                        <TableCell>
                                            {(t.type === 'EGRESO' || t.category === 'AJUSTE_CAJA') && (
                                                <Button 
                                                    variant="ghost" 
                                                    size="icon" 
                                                    onClick={() => setDeleteTarget(t.id!)}
                                                    title="Eliminar"
                                                >
                                                    <Trash2 className="h-3 w-3 text-destructive" />
                                                </Button>
                                            )}
                                        </TableCell>
                                    </TableRow>
                                ))}
                                {filteredTransactions.length === 0 && (
                                    <TableRow>
                                        <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                                            {transactionFilter === 'INGRESO'
                                                ? 'No hay ingresos en este período'
                                                : transactionFilter === 'EGRESO'
                                                    ? 'No hay egresos en este período'
                                                    : 'No hay transacciones en este período'}
                                        </TableCell>
                                    </TableRow>
                                )}
                            </TableBody>
                        </Table>
                    </div>
                </CardContent>
            </Card>

            {pendingExpenses.length > 0 && (
                <Card className="border-yellow-200">
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base flex items-center gap-2">
                            <Clock className="h-4 w-4 text-yellow-600" />
                            Egresos Pendientes de Aprobación
                        </CardTitle>
                        <CardDescription>
                            Estos egresos no se descuentan del balance hasta que un usuario autorizado los apruebe.
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        <div className="border rounded-md overflow-auto">
                            <Table className="min-w-[550px]">
                                <TableHeader>
                                    <TableRow>
                                        <TableHead className="text-xs sm:text-sm">Fecha</TableHead>
                                        <TableHead className="text-xs sm:text-sm">Estado</TableHead>
                                        <TableHead className="text-xs sm:text-sm">Categoría</TableHead>
                                        <TableHead className="text-xs sm:text-sm">Descripción</TableHead>
                                        <TableHead className="text-xs sm:text-sm">Registrado por</TableHead>
                                        <TableHead className="text-xs sm:text-sm text-right">Monto</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {pendingExpenses.map((req) => (
                                        <TableRow key={req.id}>
                                            <TableCell className="text-sm">
                                                {new Date(req.transaction_date).toLocaleDateString('es-CO')}
                                            </TableCell>
                                            <TableCell>
                                                <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-full bg-yellow-50 text-yellow-700 border border-yellow-200">
                                                    <Clock className="h-3 w-3" />
                                                    Pendiente
                                                </span>
                                            </TableCell>
                                            <TableCell className="text-sm">
                                                {CATEGORY_LABELS[req.category] || req.category}
                                            </TableCell>
                                            <TableCell className="text-sm max-w-[200px] truncate">
                                                {req.description || '-'}
                                            </TableCell>
                                            <TableCell className="text-sm text-muted-foreground">
                                                {req.created_by_name || '-'}
                                            </TableCell>
                                            <TableCell className="text-right font-medium text-yellow-700">
                                                -{formatCurrency(req.amount)}
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>
                    </CardContent>
                </Card>
            )}

            {/* Add Expense Dialog */}
            <Dialog open={showAddExpense} onOpenChange={setShowAddExpense}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle>Registrar Egreso</DialogTitle>
                    </DialogHeader>
                    {!canAutoApprove && (
                        <div className="p-3 bg-yellow-50 border border-yellow-200 rounded-md text-xs text-yellow-800 flex items-center gap-2">
                            <Clock className="h-4 w-4 shrink-0 text-yellow-600" />
                            <span>Este egreso quedará como <strong>PENDIENTE</strong> hasta que un usuario autorizado lo apruebe.</span>
                        </div>
                    )}
                    <form onSubmit={handleAddExpense} className="space-y-4">
                        <div className="space-y-2">
                            <Label>Categoría</Label>
                            <Select value={expenseCategory} onValueChange={(v: any) => setExpenseCategory(v)}>
                                <SelectTrigger>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {EXPENSE_CATEGORIES.map((cat) => (
                                        <SelectItem key={cat} value={cat}>
                                            {CATEGORY_LABELS[cat]}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-2">
                            <Label>Monto</Label>
                            <Input 
                                type="text"
                                value={expenseAmount ? formatCurrency(expenseAmount) : ''}
                                onChange={(e) => setExpenseAmount(parseCurrency(e.target.value))}
                                placeholder="$0"
                                required
                            />
                        </div>
                        <div className="space-y-2">
                            <Label>Descripción</Label>
                            <Input 
                                value={expenseDescription}
                                onChange={(e) => setExpenseDescription(e.target.value)}
                                placeholder="Ej. Compra de moto Honda Wave 2025"
                            />
                        </div>
                        <div className="space-y-2">
                            <Label>Fecha</Label>
                            <Input 
                                type="date"
                                value={expenseDate}
                                onChange={(e) => setExpenseDate(e.target.value)}
                                required
                            />
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <Button type="button" variant="outline" onClick={() => setShowAddExpense(false)} disabled={submittingExpense}>Cancelar</Button>
                            <Button type="submit" disabled={submittingExpense}>
                                {submittingExpense ? 'Registrando...' : 'Registrar'}
                            </Button>
                        </div>
                    </form>
                </DialogContent>
            </Dialog>

            {/* Add Cash Dialog */}
            <Dialog open={showAddCash} onOpenChange={setShowAddCash}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle>Agregar Dinero a Caja</DialogTitle>
                    </DialogHeader>
                    <p className="text-sm text-muted-foreground">
                        Este monto se sumará al balance sin contar como ingreso por ventas.
                    </p>
                    <form onSubmit={handleAddCash} className="space-y-4">
                        <div className="space-y-2">
                            <Label>Monto</Label>
                            <Input 
                                type="text"
                                value={cashAmount ? formatCurrency(cashAmount) : ''}
                                onChange={(e) => setCashAmount(parseCurrency(e.target.value))}
                                placeholder="$0"
                                required
                            />
                        </div>
                        <div className="space-y-2">
                            <Label>Descripción (opcional)</Label>
                            <Input 
                                value={cashDescription}
                                onChange={(e) => setCashDescription(e.target.value)}
                                placeholder="Ej. Capital inicial, préstamo, etc."
                            />
                        </div>
                        <div className="space-y-2">
                            <Label>Fecha</Label>
                            <Input 
                                type="date"
                                value={cashDate}
                                onChange={(e) => setCashDate(e.target.value)}
                                required
                            />
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <Button type="button" variant="outline" onClick={() => setShowAddCash(false)}>Cancelar</Button>
                            <Button type="submit">Agregar</Button>
                        </div>
                    </form>
                </DialogContent>
            </Dialog>

            <ConfirmDialog
                open={deleteTarget !== null}
                onOpenChange={(open) => !open && setDeleteTarget(null)}
                title="Eliminar Transacción"
                description="¿Está seguro de eliminar esta transacción? Esta acción no se puede deshacer."
                confirmLabel="Eliminar"
                variant="danger"
                onConfirm={() => { if (deleteTarget) return handleDeleteTransaction(deleteTarget); }}
            />
        </div>
    );
};
