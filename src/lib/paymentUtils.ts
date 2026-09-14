import { addDays, getDay, startOfDay, isBefore, isAfter, isSameDay } from 'date-fns';

export function calculateOverdueInfo(plan: any): { overdueInstallments: number, nextDueDate: Date | null } {
    if (!plan || !plan.start_date) {
        return { overdueInstallments: 0, nextDueDate: null };
    }
    
    // Parse using local timezone logic
    const startDateStr = plan.start_date.split('T')[0];
    const [year, month, day] = startDateStr.split('-').map(Number);
    const startDate = startOfDay(new Date(year, month - 1, day));
    const now = startOfDay(new Date());
    
    // Si la entrega está cerrada, congelamos la fecha de corte a closed_at
    let calculationEndDate = now;
    if (plan.status === 'CERRADO' && plan.closed_at) {
        try {
            const closedDateStr = typeof plan.closed_at === 'string' ? plan.closed_at.split('T')[0] : '';
            if (closedDateStr) {
                const [cYear, cMonth, cDay] = closedDateStr.split('-').map(Number);
                calculationEndDate = startOfDay(new Date(cYear, cMonth - 1, cDay));
            } else {
                calculationEndDate = startOfDay(new Date(plan.closed_at));
            }
        } catch (e) {
            console.error("Error parsing closed_at date:", e);
            calculationEndDate = now;
        }
    }
    
    if (isAfter(startDate, calculationEndDate)) {
        // Start date is in the future relative to calculation limit
        return { overdueInstallments: 0, nextDueDate: startDate };
    }
    
    const paid = Number(plan.installments_paid) || 0;
    
    let periodsElapsed = 0;
    let nextDue = new Date(startDate);

    if (plan.payment_frequency === 'DIARIO') {
        const dayMap: Record<string, number> = {
            'domingo': 0, 'lunes': 1, 'martes': 2, 'miercoles': 3, 
            'jueves': 4, 'viernes': 5, 'sabado': 6
        };
        let rawExcluded = plan.excluded_days || [];
        if (typeof rawExcluded === 'string') {
            rawExcluded = rawExcluded.split(',').map((d: string) => d.trim()).filter((d: string) => d !== '');
        }
        const excludedDays = rawExcluded.map((d: string) => dayMap[d.toLowerCase()] ?? -1);

        // Calculate periods elapsed (valid days only)
        let validDaysElapsed = 0;
        let iterDate = addDays(startDate, 1);
        while (isBefore(iterDate, calculationEndDate) || isSameDay(iterDate, calculationEndDate)) {
            if (!excludedDays.includes(getDay(iterDate))) {
                validDaysElapsed++;
            }
            iterDate = addDays(iterDate, 1);
        }
        periodsElapsed = validDaysElapsed;

        // Calculate next due date (jump forward 'paid + 1' valid days from start date)
        let targetValidDays = paid + 1;
        let currentValidDays = 0;
        let walkDate = new Date(startDate);
        while (currentValidDays < targetValidDays) {
            walkDate = addDays(walkDate, 1);
            if (!excludedDays.includes(getDay(walkDate))) {
                currentValidDays++;
            }
        }
        nextDue = walkDate;
        
    } else {
        // For other frequencies
        let daysPerPeriod = 7;
        if (plan.payment_frequency === 'SEMANAL') daysPerPeriod = 7;
        if (plan.payment_frequency === 'QUINCENAL') daysPerPeriod = 15;
        if (plan.payment_frequency === 'MENSUAL') daysPerPeriod = 30; // Approximation

        const diffTime = calculationEndDate.getTime() - startDate.getTime();
        const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24)); 
        
        periodsElapsed = Math.floor(diffDays / daysPerPeriod);
        
        const nextInstallmentNumber = Math.floor(paid) + 1;
        // nextDue = startDate + nextInstallmentNumber * daysPerPeriod
        nextDue = addDays(startDate, nextInstallmentNumber * daysPerPeriod);
    }

    const overdue = Math.max(0, periodsElapsed - paid);

    return {
        overdueInstallments: overdue,
        nextDueDate: nextDue
    };
}
