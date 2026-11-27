import list from 'virtual:assets';
const set = new Set(list);
export const assets = set;
export const has = p => set.has(p);                                   // ligger filen i public/?
export const url = p => import.meta.env.BASE_URL + p.replace(/^\//, '');
