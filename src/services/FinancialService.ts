import { supabase } from '@/config/supabaseClient';
import { FinancialTransaction, FinancialSummary, ReportPeriod, TransactionCategory, ExpenseRequest } from '@/models/FinancialTransaction';
import { fetchAllPaginated } from '@/lib/supabasePagination';

const isMissingTableError = (error: any): boolean => {
    const code = error?.code;
    const msg = error?.message || '';
    return code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('schema cache');
};

export const FinancialService = {
    /**
     * Create a financial transaction
     */
    async createTransaction(transaction: Omit<FinancialTransaction, 'id' | 'created_at'>): Promise<FinancialTransaction> {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) throw new Error("No user logged in");

        const { data, error } = await supabase
            .from('financial_transactions')
            .insert({
                business_id: transaction.business_id,
                user_id: user.id,
                type: transaction.type,
                category: transaction.category,
                amount: transaction.amount,
                description: transaction.description,
                reference_id: transaction.reference_id,
                transaction_date: transaction.transaction_date || new Date().toISOString(),
            })
            .select()
            .single();

        if (error) throw error;
        return data;
    },

    /**
     * Get financial summary for a business filtered by period.
     * Uses automatic pagination (fetchAllPaginated) to overcome Supabase PostgREST's
     * silent 1,000-row limit and ensure accurate financial calculations.
     */
    async getFinancialSummary(businessId: string, period: ReportPeriod | 'todo', customDate?: Date): Promise<FinancialSummary> {
        let startDateIso: string | undefined;
        let endDateIso: string | undefined;

        // Only apply date filter if not 'todo'
        if (period !== 'todo') {
            const { startDate, endDate } = this.getDateRange(period, customDate);
            startDateIso = startDate.toISOString();
            endDateIso = endDate.toISOString();
        }

        // Fetch all transactions across multiple 1000-record pages deterministically
        const transactions = await fetchAllPaginated<FinancialTransaction>(() => {
            let query = supabase
                .from('financial_transactions')
                .select('*')
                .eq('business_id', businessId)
                .order('id', { ascending: true }); // Deterministic ordering is required for stable pagination

            if (startDateIso && endDateIso) {
                query = query
                    .gte('transaction_date', startDateIso)
                    .lte('transaction_date', endDateIso);
            }

            return query;
        });

        // Sort descending by transaction_date for UI presentation (newest first)
        transactions.sort((a, b) => {
            const dateA = new Date(a.transaction_date || a.created_at || 0).getTime();
            const dateB = new Date(b.transaction_date || b.created_at || 0).getTime();
            return dateB - dateA;
        });

        const totalIncome = transactions
            .filter(t => t.type === 'INGRESO' && t.category !== 'AJUSTE_CAJA')
            .reduce((sum, t) => sum + Number(t.amount || 0), 0);
        const totalExpenses = transactions
            .filter(t => t.type === 'EGRESO')
            .reduce((sum, t) => sum + Number(t.amount || 0), 0);
        const adjustments = transactions
            .filter(t => t.category === 'AJUSTE_CAJA')
            .reduce((sum, t) => sum + Number(t.amount || 0), 0);

        return {
            totalIncome,
            totalExpenses,
            adjustments,
            profit: totalIncome - totalExpenses,
            balance: totalIncome + adjustments - totalExpenses,
            transactions,
        };
    },

    /**
     * Get global cumulative balance for a business.
     * Attempts to use the high-performance Postgres RPC function if available;
     * falls back to paginated historical calculation.
     */
    async getGlobalBalance(businessId: string): Promise<number> {
        try {
            const { data, error } = await supabase.rpc('get_balance_global', {
                p_business_id: businessId
            });
            if (!error && data !== null) {
                return Number(data);
            }
        } catch {
            // Fallback if RPC function is not yet installed in Supabase
        }

        const summary = await this.getFinancialSummary(businessId, 'todo');
        return summary.balance;
    },

    /**
     * Get all transactions for a business, optionally filtered.
     * Uses pagination if limit > 1000 or omitted.
     */
    async getTransactions(
        businessId: string, 
        options?: { 
            type?: 'INGRESO' | 'EGRESO'; 
            category?: TransactionCategory;
            startDate?: string;
            endDate?: string;
            limit?: number;
        }
    ): Promise<FinancialTransaction[]> {
        if (options?.limit && options.limit <= 1000) {
            let query = supabase
                .from('financial_transactions')
                .select('*')
                .eq('business_id', businessId)
                .order('transaction_date', { ascending: false });

            if (options.type) {
                query = query.eq('type', options.type);
            }
            if (options.category) {
                query = query.eq('category', options.category);
            }
            if (options.startDate) {
                query = query.gte('transaction_date', options.startDate);
            }
            if (options.endDate) {
                query = query.lte('transaction_date', options.endDate);
            }
            query = query.limit(options.limit);

            const { data, error } = await query;
            if (error) throw error;
            return data || [];
        }

        const transactions = await fetchAllPaginated<FinancialTransaction>(() => {
            let query = supabase
                .from('financial_transactions')
                .select('*')
                .eq('business_id', businessId)
                .order('id', { ascending: true });

            if (options?.type) {
                query = query.eq('type', options.type);
            }
            if (options?.category) {
                query = query.eq('category', options.category);
            }
            if (options?.startDate) {
                query = query.gte('transaction_date', options.startDate);
            }
            if (options?.endDate) {
                query = query.lte('transaction_date', options.endDate);
            }

            return query;
        }, { maxRows: options?.limit });

        transactions.sort((a, b) => {
            const dateA = new Date(a.transaction_date || a.created_at || 0).getTime();
            const dateB = new Date(b.transaction_date || b.created_at || 0).getTime();
            return dateB - dateA;
        });

        return transactions;
    },

    /**
     * Delete a transaction
     */
    async deleteTransaction(transactionId: string) {
        const { error } = await supabase
            .from('financial_transactions')
            .delete()
            .eq('id', transactionId);

        if (error) throw error;
    },

    /**
     * Calculate date range for a given period
     */
    getDateRange(period: ReportPeriod | 'todo', referenceDate?: Date): { startDate: Date; endDate: Date } {
        const now = referenceDate || new Date();
        let startDate: Date;
        let endDate: Date;

        switch (period) {
            case 'diario':
                startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
                endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
                break;
            case 'semanal':
                // Start from Monday of current week
                const dayOfWeek = now.getDay();
                const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
                startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diffToMonday, 0, 0, 0);
                endDate = new Date(startDate);
                endDate.setDate(startDate.getDate() + 6);
                endDate.setHours(23, 59, 59, 999);
                break;
            case 'mensual':
                startDate = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0);
                endDate = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
                break;
            default:
                startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
                endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
        }

        return { startDate, endDate };
    },

    /**
     * Record an income from an approved payment automatically
     */
    async recordPaymentIncome(businessId: string, paymentAmount: number, paymentId: string, description?: string) {
        return this.createTransaction({
            business_id: businessId,
            type: 'INGRESO',
            category: 'PAGO_CUOTA',
            amount: paymentAmount,
            description: description || 'Pago de cuota aprobado',
            reference_id: paymentId,
            transaction_date: new Date().toISOString(),
        });
    },

    /**
     * Record a down payment income
     */
    async recordDownPaymentIncome(businessId: string, amount: number, vehiclePlate: string) {
        return this.createTransaction({
            business_id: businessId,
            type: 'INGRESO',
            category: 'CUOTA_INICIAL',
            amount,
            description: `Cuota inicial - Vehículo ${vehiclePlate}`,
            transaction_date: new Date().toISOString(),
        });
    },

    /**
     * Create a pending expense request for users without auto-approval permission
     */
    async createExpenseRequest(request: {
        business_id: string;
        category: TransactionCategory;
        amount: number;
        description?: string;
        transaction_date?: string;
    }): Promise<ExpenseRequest> {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) throw new Error("No user logged in");

        const displayName = user.user_metadata?.first_name
            ? `${user.user_metadata.first_name} ${user.user_metadata.last_name || ''}`.trim()
            : user.email || 'Usuario';

        const { data, error } = await supabase
            .from('expense_requests')
            .insert({
                business_id: request.business_id,
                user_id: user.id,
                category: request.category,
                amount: request.amount,
                description: request.description,
                transaction_date: request.transaction_date || new Date().toISOString(),
                status: 'PENDIENTE',
                created_by_name: displayName,
            })
            .select()
            .single();

        if (error) {
            if (isMissingTableError(error)) {
                throw new Error('La tabla expense_requests aún no existe en Supabase. Ejecuta la migración 27_expense_requests.sql.');
            }
            throw error;
        }
        return data;
    },

    /**
     * Get all pending expense requests for a business
     */
    async getPendingExpenseRequests(businessId: string): Promise<ExpenseRequest[]> {
        try {
            const requests = await fetchAllPaginated<ExpenseRequest>(() => {
                return supabase
                    .from('expense_requests')
                    .select('*')
                    .eq('business_id', businessId)
                    .eq('status', 'PENDIENTE')
                    .order('id', { ascending: true });
            });

            requests.sort((a, b) => {
                const dateA = new Date(a.created_at || a.transaction_date || 0).getTime();
                const dateB = new Date(b.created_at || b.transaction_date || 0).getTime();
                return dateB - dateA;
            });

            return requests;
        } catch (error: any) {
            if (isMissingTableError(error)) {
                return [];
            }
            throw error;
        }
    },

    /**
     * Approve a pending expense request and record it in financial_transactions
     */
    async approveExpenseRequest(requestId: string): Promise<FinancialTransaction> {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) throw new Error("No user logged in");

        const { data: approvedRequest, error: updateError } = await supabase
            .from('expense_requests')
            .update({
                status: 'APROBADO',
                approved_by: user.id,
                approved_at: new Date().toISOString(),
            })
            .eq('id', requestId)
            .eq('status', 'PENDIENTE')
            .select()
            .single();

        if (updateError) throw updateError;
        if (!approvedRequest) throw new Error('La solicitud de egreso ya fue procesada.');

        const { data: transaction, error: txError } = await supabase
            .from('financial_transactions')
            .insert({
                business_id: approvedRequest.business_id,
                user_id: approvedRequest.user_id || user.id,
                type: 'EGRESO',
                category: approvedRequest.category,
                amount: approvedRequest.amount,
                description: approvedRequest.description,
                reference_id: approvedRequest.id,
                transaction_date: approvedRequest.transaction_date || new Date().toISOString(),
            })
            .select()
            .single();

        if (txError) {
            // Roll back approval status so the request does not stay APROBADO without a transaction
            await supabase
                .from('expense_requests')
                .update({
                    status: 'PENDIENTE',
                    approved_by: null,
                    approved_at: null,
                })
                .eq('id', requestId);
            throw txError;
        }

        return transaction;
    },

    /**
     * Deny a pending expense request
     */
    async denyExpenseRequest(requestId: string): Promise<void> {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) throw new Error("No user logged in");

        const { error } = await supabase
            .from('expense_requests')
            .update({
                status: 'DENEGADO',
                approved_by: user.id,
                approved_at: new Date().toISOString(),
            })
            .eq('id', requestId)
            .eq('status', 'PENDIENTE');

        if (error) throw error;
    },
};
