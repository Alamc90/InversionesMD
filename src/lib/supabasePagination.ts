/**
 * Helper to fetch all records from a Supabase PostgREST query
 * automatically splitting requests into blocks of pageSize (default 1000, max allowed by PostgREST).
 *
 * IMPORTANT: The query in queryFactory SHOULD include a deterministic order
 * (e.g. .order('id', { ascending: true })) to prevent duplicate or missing records across pages.
 */
export interface FetchAllPaginatedOptions {
    pageSize?: number;
    maxRows?: number;
}

export async function fetchAllPaginated<T = any>(
    queryFactory: () => any,
    options?: FetchAllPaginatedOptions | number
): Promise<T[]> {
    const pageSize = typeof options === 'number' ? options : (options?.pageSize || 1000);
    const maxRows = typeof options === 'object' ? options.maxRows : undefined;

    let all: T[] = [];
    let from = 0;

    while (true) {
        const nextLimit = maxRows ? Math.min(pageSize, maxRows - all.length) : pageSize;
        if (nextLimit <= 0) break;

        const { data, error } = await queryFactory().range(from, from + nextLimit - 1);

        if (error) {
            console.error('Error fetching paginated data:', error);
            throw error;
        }

        if (!data || data.length === 0) break;

        all = all.concat(data);

        // If the page returned fewer rows than requested, we reached the end
        if (data.length < nextLimit) break;

        // If a max row limit was requested and reached, stop
        if (maxRows && all.length >= maxRows) break;

        from += data.length;
    }

    return all;
}
