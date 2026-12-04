import { authCopy } from '@/lib/auth-translations';
import { supportCopy } from '@/lib/support-translations';
import { navCopy } from '@/lib/nav-translations';
import { workspaceCopy } from '@/lib/workspace-translations';
import { errorCopy } from '@/lib/error-translations';
import { legalCopy } from '@/lib/legal-translations';
import { walletCopy } from '@/lib/wallet-translations';

export const languages = ['EN', 'YO', 'HA', 'IG', 'PCM'] as const;
export type Language = (typeof languages)[number];

const copy: Record<Language, Record<string, string>> = {
  EN: {
    liveParks: 'Live Parks', how: 'How It Works', portals: '6 Portals', pricing: 'Pricing & Ranks', amebo: 'Amebo AI', buyData: 'Buy Data', login: 'Log In', getStarted: 'Get Started Free',
    eyebrow: 'NIGERIA IS MOVING · LIVE PARK NETWORK', headline: 'Stop waiting hours at the motor park.', headlineAccent: 'See live seats, book ahead & move smarter.',
    description: 'Real-time bus visibility across Ogun, Lagos & all 36 states + FCT—with offline QR tickets, last-mile bikes, dispatch riders, Amebo AI, and affordable data.',
    findRide: 'Find your next ride', state: 'STATE', origin: 'FROM PARK / AREA', destination: 'TO CITY / PARK', search: 'Search with Photon', findBuses: 'Find Live Buses', parkDirectory: 'Park directory:',
    verified: 'Verified park partners', offline: 'Offline-ready tickets', updates: 'Live trip updates', readAloud: 'Read page aloud',
  },
  YO: {
    liveParks: 'Àwọn Pákì Tó Ń Ṣiṣẹ́', how: 'Bí Ó Ṣe Ń Ṣiṣẹ́', portals: 'Ètò 6', pricing: 'Owó & Ìpele', amebo: 'Amebo AI', buyData: 'Ra Data', login: 'Wọlé', getStarted: 'Bẹ̀rẹ̀ Lófẹ̀ẹ́',
    eyebrow: 'NÀÍJÍRÍÀ Ń RÌN · NẸ́TÍWỌ́KÌ PÁKÌ', headline: 'Má ṣe dúró fún wákàtí ní ibùdó ọkọ.', headlineAccent: 'Wo àga tó wà, ṣe ìwé àṣẹ síwájú, kí o rìn dáadáa.',
    description: 'Wo ọkọ̀ akérò ní Ogun, Èkó àti gbogbo ìpínlẹ̀ 36 pẹ̀lú FCT—ìwé QR tí ń ṣiṣẹ́ láìsí nẹ́tíwọ́kì, alùpùpù, àwọn aṣojú ìfiránṣẹ́ àti data tó rọrùn.',
    findRide: 'Wá ìrìn àjò rẹ', state: 'ÌPÍNLẸ̀', origin: 'LÁTI PÁKÌ / ÀGBÈGBÈ', destination: 'ÌLÚ / PÁKÌ ÀJỌ', search: 'Wá pẹ̀lú Photon', findBuses: 'Wá Ọkọ̀ Tó Wà', parkDirectory: 'Àkójọ pákì:', verified: 'Àwọn pákì tí a fọwọ́ sí', offline: 'Ìwé àṣẹ tó ń ṣiṣẹ́ láìsí nẹ́tíwọ́kì', updates: 'Ìròyìn ìrìn àjò lẹ́sẹ̀kẹsẹ̀', readAloud: 'Ka ojú-ewé sókè',
  },
  HA: {
    liveParks: 'Tashoshin Mota Masu Aiki', how: 'Yadda Yake Aiki', portals: 'Sashe 6', pricing: 'Farashi da Matsayi', amebo: 'Amebo AI', buyData: 'Sayi Data', login: 'Shiga', getStarted: 'Fara Kyauta',
    eyebrow: 'NAJERIYA NA CI GABA · HANYAR TASHOSHIN MOTA', headline: 'Ka daina jira awanni a tashar mota.', headlineAccent: 'Duba kujerun da ke akwai, yi booking tun wuri.',
    description: 'Duba motocin haya a Ogun, Legas da jihohi 36 tare da FCT—tikitin QR mai aiki ba tare da intanet ba, babura da isar da kaya.',
    findRide: 'Nemo tafiyarka', state: 'JIHA', origin: 'DAGA TASHAR MOTA / YANKI', destination: 'ZUWA BIRNI / TASHAR MOTA', search: 'Nema da Photon', findBuses: 'Nemo Motoci', parkDirectory: 'Jerin tashoshi:', verified: 'Tashoshin mota da aka tantance', offline: 'Tikitin da ke aiki ba tare da intanet ba', updates: 'Sabbin bayanan tafiya kai tsaye', readAloud: 'Karanta shafin da murya',
  },
  IG: {
    liveParks: 'Ebe Ụgbọala Na-arụ Ọrụ', how: 'Otu O Si Arụ Ọrụ', portals: 'Ọnụ Ụzọ 6', pricing: 'Ọnụ Ego na Ọkwa', amebo: 'Amebo AI', buyData: 'Zụta Data', login: 'Banye', getStarted: 'Malite n’efu',
    eyebrow: 'NAỊJIRỊA NAAGA N’IHU · NETWỌK EBE ỤGBỌALA', headline: 'Kwụsị ichere ọtụtụ awa n’ọdụ ụgbọala.', headlineAccent: 'Lee oche dị, deba tupu oge eruo, gaa nke ọma.',
    description: 'Hụ ụgbọala n’Ogun, Lagos na steeti 36 tinyere FCT—tiketi QR na-arụ ọrụ n’enweghị ịntanetị, ọgba tum tum na nnyefe ngwugwu.',
    findRide: 'Chọta njem gị', state: 'STEETI', origin: 'SITE N’ỌDỤ / MPAGARA', destination: 'RUE OBO DỊ / ỌDỤ', search: 'Jiri Photon chọọ', findBuses: 'Chọta Ụgbọala', parkDirectory: 'Ndepụta ọdụ:', verified: 'Ndị mmekọ ọdụ ụgbọala enyochara', offline: 'Tiketi na-arụ ọrụ n’enweghị ịntanetị', updates: 'Ozi njem ozugbo', readAloud: 'Gụọ ibe a n’olu',
  },
  PCM: {
    liveParks: 'Parks Wey Dey Work', how: 'How E Dey Work', portals: '6 Portals', pricing: 'Price & Ranks', amebo: 'Amebo AI', buyData: 'Buy Data', login: 'Log In', getStarted: 'Start Free',
    eyebrow: 'NIGERIA DEY MOVE · LIVE PARK NETWORK', headline: 'No wait for hours for motor park again.', headlineAccent: 'See seats wey dey, book ahead make you move sharp.',
    description: 'See buses for Ogun, Lagos and all 36 states plus FCT—with offline QR tickets, last-mile bikes, dispatch riders, Amebo AI and affordable data.',
    findRide: 'Find your next ride', state: 'STATE', origin: 'FROM PARK / AREA', destination: 'TO CITY / PARK', search: 'Search with Photon', findBuses: 'Find Buses Wey Dey', parkDirectory: 'Park list:', verified: 'Verified park partners', offline: 'Tickets wey work offline', updates: 'Live trip updates', readAloud: 'Read this page aloud',
  },
};

const sharedCopy:Record<Language,Record<string,string>>={
  EN:{'Switch workspace':'Switch workspace','Trip operations':'Trip operations','Preparing your workspace…':'Preparing your workspace…','Explore':'Explore','Tickets':'Tickets','Bike & parcels':'Bike & parcels','Amebo':'Amebo','Wallet':'Wallet','Buy data':'Buy data','Messages':'Messages','Notifications':'Notifications','Settings':'Settings','Support':'Support','Workspace':'Workspace','My trips':'My trips','Boarding scanner':'Boarding scanner','Live radar':'Live radar','Active job':'Active job','Deliveries':'Deliveries','Terminal':'Terminal','Trips':'Trips','Scanner':'Scanner','Command map':'Command map','Escalations':'Escalations','Role requests':'Role requests','Disputes':'Disputes','Audit activity':'Audit activity','Passenger':'Passenger','Driver':'Driver','Bus driver':'Bus driver','Biker':'Biker','Dispatch rider':'Dispatch rider','Dispatcher':'Dispatcher','Park operator':'Park operator','DE RIDE Admin':'DE RIDE Admin','Welcome back':'Welcome back','Sign in':'Sign in','Continue securely':'Continue securely','Email address':'Email address','Password':'Password','Your details':'Your details','Secure your account':'Secure your account','Verify your email':'Verify your email','Continue':'Continue','Create account':'Create account','Verify email':'Verify email','Already registered?':'Already registered?','Sign in instead':'Sign in instead','Sign out':'Sign out','Open navigation':'Open navigation','Account menu':'Account menu','Live':'Live','Connecting':'Connecting','Reconnecting':'Reconnecting','Offline':'Offline','Retry':'Retry','Close navigation':'Close navigation'},
  YO:{'Switch workspace':'Yí ibi iṣẹ́ padà','Trip operations':'Ìṣàkóso ìrìn àjò','Preparing your workspace…':'A ń ṣètò ibi iṣẹ́ rẹ…','Explore':'Ṣàwárí','Tickets':'Tíkẹ́ẹ̀tì','Bike & parcels':'Alùpùpù àti ẹrù','Amebo':'Amebo','Wallet':'Àpò owó','Buy data':'Ra data','Messages':'Ìfiránṣẹ́','Notifications':'Ìfitónilétí','Settings':'Ètò','Support':'Ìrànlọ́wọ́','Workspace':'Ibi iṣẹ́','My trips':'Àwọn ìrìn àjò mi','Boarding scanner':'Ẹ̀rọ ṣíṣàyẹ̀wò','Live radar':'Radar láàyè','Active job':'Iṣẹ́ tó ń lọ','Deliveries':'Ìfiránṣẹ́ ẹrù','Terminal':'Ibùdó ọkọ','Trips':'Ìrìn àjò','Scanner':'Ẹ̀rọ ṣíṣàyẹ̀wò','Command map':'Máàpù àṣẹ','Escalations':'Àwọn ọ̀ràn pajawiri','Role requests':'Àwọn ìbéèrè ipa','Disputes':'Àríyànjiyàn','Audit activity':'Ìṣe àyẹ̀wò','Passenger':'Arìnrìn-àjò','Driver':'Awakọ̀','Bus driver':'Awakọ̀ bọ́ọ̀sì','Biker':'Awakọ̀ alùpùpù','Dispatch rider':'Aṣojú ìfiránṣẹ́','Dispatcher':'Olùṣètò ọkọ','Park operator':'Olùdarí pákì','DE RIDE Admin':'Alábòójútó DE RIDE','Welcome back':'Ẹ káàbọ̀ padà','Sign in':'Wọlé','Continue securely':'Tẹ̀síwájú láìléwu','Email address':'Àdírẹ́sì ímeèlì','Password':'Ọ̀rọ̀ aṣínà','Your details':'Àlàyé rẹ','Secure your account':'Dá ààbò sí àkọọ́lẹ̀ rẹ','Verify your email':'Jẹ́rìí ímeèlì rẹ','Continue':'Tẹ̀síwájú','Create account':'Ṣẹ̀dá àkọọ́lẹ̀','Verify email':'Jẹ́rìí ímeèlì','Already registered?':'Ṣe o ti forúkọ sílẹ̀?','Sign in instead':'Wọlé dípò rẹ','Sign out':'Jade','Open navigation':'Ṣí ìlọ kiri','Account menu':'Akojọ àkọọ́lẹ̀','Live':'Láàyè','Connecting':'Ń so pọ̀','Reconnecting':'Ń tún so pọ̀','Offline':'Láìsí intanẹẹti','Retry':'Tún ṣe','Close navigation':'Tí àtọ̀nà pa'},
  HA:{'Switch workspace':'Canja wurin aiki','Trip operations':'Ayyukan tafiya','Preparing your workspace…':'Ana shirya wurin aikinka…','Explore':'Bincika','Tickets':'Tikiti','Bike & parcels':'Babur da kaya','Amebo':'Amebo','Wallet':'Asusu','Buy data':'Sayi data','Messages':'Sakonni','Notifications':'Sanarwa','Settings':'Saituna','Support':'Taimako','Workspace':'Wurin aiki','My trips':'Tafiyoyina','Boarding scanner':'Na’urar duba tikiti','Live radar':'Radar kai tsaye','Active job':'Aikin yanzu','Deliveries':'Isar da kaya','Terminal':'Tashar mota','Trips':'Tafiyoyi','Scanner':'Na’urar dubawa','Command map':'Taswirar umarni','Escalations':'Rahotannin gaggawa','Role requests':'Buƙatun matsayi','Disputes':'Rikici','Audit activity':'Ayyukan bincike','Passenger':'Fasinja','Driver':'Direba','Bus driver':'Direban mota','Biker':'Direban babur','Dispatch rider':'Mai kai kaya','Dispatcher':'Mai tsara tafiye-tafiye','Park operator':'Mai kula da tashar mota','DE RIDE Admin':'Mai gudanarwa','Welcome back':'Barka da dawowa','Sign in':'Shiga','Continue securely':'Ci gaba cikin tsaro','Email address':'Adireshin imel','Password':'Kalmar sirri','Your details':'Bayananka','Secure your account':'Kare asusunka','Verify your email':'Tabbatar da imel','Continue':'Ci gaba','Create account':'Ƙirƙiri asusu','Verify email':'Tabbatar da imel','Already registered?':'Ka riga ka yi rajista?','Sign in instead':'Shiga maimakon','Sign out':'Fita','Open navigation':'Buɗe kewayawa','Account menu':'Menu na asusu','Live':'Kai tsaye','Connecting':'Ana haɗi','Reconnecting':'Ana sake haɗi','Offline':'Babu intanet','Retry':'Sake gwadawa','Close navigation':'Rufe kewayawa'},
  IG:{'Switch workspace':'Gbanwee ebe ọrụ','Trip operations':'Nlekọta njem','Preparing your workspace…':'A na-akwadebe ebe ọrụ gị…','Explore':'Chọpụta','Tickets':'Tiketi','Bike & parcels':'Ịnyịnya na ngwugwu','Amebo':'Amebo','Wallet':'Akpa ego','Buy data':'Zụta data','Messages':'Ozi','Notifications':'Ọkwa','Settings':'Ntọala','Support':'Nkwado','Workspace':'Ebe ọrụ','My trips':'Njem m','Boarding scanner':'Igwe nyocha tiketi','Live radar':'Radar ozugbo','Active job':'Ọrụ na-aga','Deliveries':'Nnyefe','Terminal':'Ọdụ ụgbọala','Trips':'Njem','Scanner':'Igwe nyocha','Command map':'Maapụ iwu','Escalations':'Ozi ngwa ngwa','Role requests':'Arịrịọ ọrụ','Disputes':'Esemokwu','Audit activity':'Nyocha ọrụ','Passenger':'Onye njem','Driver':'Onye ọkwọ ụgbọala','Bus driver':'Onye ọkwọ bọs','Biker':'Onye ọkwọ ọgba tum tum','Dispatch rider':'Onye nnyefe','Dispatcher':'Onye nhazi','Park operator':'Onye njikwa ọdụ','DE RIDE Admin':'Onye nchịkwa','Welcome back':'Nnọọ ọzọ','Sign in':'Banye','Continue securely':'Gaa n’ihu na nchekwa','Email address':'Adreesị ozi-e','Password':'Okwuntughe','Your details':'Nkọwa gị','Secure your account':'Chebe akaụntụ gị','Verify your email':'Kwenye ozi-e gị','Continue':'Gaa n’ihu','Create account':'Mepụta akaụntụ','Verify email':'Kwenye ozi-e','Already registered?':'Ị debanyela aha?','Sign in instead':'Banye kama','Sign out':'Pụọ','Open navigation':'Mepee njem','Account menu':'Nchịkọta akaụntụ','Live':'Ozugbo','Connecting':'Na-ejikọ','Reconnecting':'Na-ejikọ ọzọ','Offline':'Enweghị intanet','Retry':'Nwalee ọzọ','Close navigation':'Mechie njem'},
  PCM:{'Switch workspace':'Switch workspace','Trip operations':'Trip operations','Preparing your workspace…':'We dey prepare your workspace…','Explore':'Explore','Tickets':'Tickets','Bike & parcels':'Bike & parcels','Amebo':'Amebo','Wallet':'Wallet','Buy data':'Buy data','Messages':'Messages','Notifications':'Notifications','Settings':'Settings','Support':'Support','Workspace':'Workspace','My trips':'My trips','Boarding scanner':'Check ticket','Live radar':'Live radar','Active job':'Current job','Deliveries':'Deliveries','Terminal':'Motor park','Trips':'Trips','Scanner':'Scanner','Command map':'Control map','Escalations':'Urgent reports','Role requests':'Role requests','Disputes':'Disputes','Audit activity':'Audit history','Passenger':'Passenger','Driver':'Driver','Bus driver':'Bus driver','Biker':'Biker','Dispatch rider':'Dispatch rider','Dispatcher':'Dispatcher','Park operator':'Motor park manager','DE RIDE Admin':'DE RIDE Admin','Welcome back':'Welcome back','Sign in':'Log in','Continue securely':'Continue safely','Email address':'Email address','Password':'Password','Your details':'Your details','Secure your account':'Protect your account','Verify your email':'Confirm your email','Continue':'Continue','Create account':'Create account','Verify email':'Confirm email','Already registered?':'You don already register?','Sign in instead':'Log in instead','Sign out':'Comot','Open navigation':'Open navigation','Account menu':'Account menu','Live':'Live','Connecting':'De connect','Reconnecting':'De connect again','Offline':'No network','Retry':'Try again','Close navigation':'Close navigation'},
};

function interpolate(text: string, params?: Record<string, string | number>): string {
  if (!params) return text;
  return Object.entries(params).reduce((result, [key, value]) => result.replaceAll(`{${key}}`, String(value)), text);
}

/** Translate a key, optionally replacing {placeholders} with runtime values. */
export function translate(language: Language, key: string, params?: Record<string, string | number>): string {
  const text = copy[language][key]
    ?? sharedCopy[language][key]
    ?? authCopy[language][key]
    ?? supportCopy[language][key]
    ?? navCopy[language][key]
    ?? workspaceCopy[language][key]
    ?? errorCopy[language][key]
    ?? legalCopy[language][key]
    ?? walletCopy[language][key]
    ?? copy.EN[key]
    ?? sharedCopy.EN[key]
    ?? authCopy.EN[key]
    ?? supportCopy.EN[key]
    ?? navCopy.EN[key]
    ?? workspaceCopy.EN[key]
    ?? errorCopy.EN[key]
    ?? legalCopy.EN[key]
    ?? walletCopy.EN[key]
    ?? key;
  return interpolate(text, params);
}

/** Kept for callers that only need the shared/navigation dictionary. */
export function translateShared(language:Language,key:string):string{return translate(language,key)}

export const htmlLanguage: Record<Language, string> = { EN: 'en', YO: 'yo', HA: 'ha', IG: 'ig', PCM: 'en-NG' };
