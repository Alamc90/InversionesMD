import { supabase } from '@/config/supabaseClient';
import { FinancialTransaction, FinancialSummary, ReportPeriod, TransactionCategory } from '@/models/FinancialTransaction';
import { fetchAllPaginated } from '@/lib/supabasePagination';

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
    async getFinancialSummary(businessId: string, period: ReportPeriod, customDate?: Date): Promise<FinancialSummary> {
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
    getDateRange(period: ReportPeriod, referenceDate?: Date): { startDate: Date; endDate: Date } {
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
};
