import type {MetadataRoute} from 'next';
import {appURL} from '@/lib/app-url';
export default function robots():MetadataRoute.Robots{const base=appURL().origin;return{rules:{userAgent:'*',allow:['/','/register/','/terms','/privacy','/refund-policy'],disallow:['/admin/','/driver/','/biker/','/dispatch-rider/','/park-operator/','/passenger/','/wallet','/withdraw','/withdrawals','/tickets','/messages','/support','/settings','/transactions','/notifications','/subscriptions','/data','/amebo','/payment/']},sitemap:`${base}/sitemap.xml`}}
