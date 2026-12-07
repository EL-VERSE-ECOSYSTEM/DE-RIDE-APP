import type {MetadataRoute} from 'next';
import {appURL} from '@/lib/app-url';
const publicRoutes=['/','/login','/register/passenger','/register/driver','/register/biker','/register/dispatcher','/register/park-operator','/terms','/privacy','/cookies','/refund-policy'];
export default function sitemap():MetadataRoute.Sitemap{const base=appURL().origin;return publicRoutes.map(path=>({url:`${base}${path}`,lastModified:new Date(),changeFrequency:path==='/'?'daily':'monthly',priority:path==='/'?1:path==='/login'?0.7:0.5}))}
