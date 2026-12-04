import type { Language } from '@/lib/translations';

/** Short, plain-language summaries shown above the full English legal text. */
export const legalCopy: Record<Language, Record<string, string>> = {
  EN: {
    'In short': 'In short',
    'legalEnglishNote': 'The full policy below is in English. The English version is the governing text.',
    'termsSummary': 'Create one account and use it only for the role you are approved for. Never share your sign-in details. Operational roles may require identity, vehicle or park verification. Payments and refunds follow the published rules.',
    'privacySummary': 'We use account, trip and device data to run bookings, safety tools and support. Location sharing is optional and used only during supported trips. You can change your language, theme and location preferences in Settings.',
    'cookiesSummary': 'DE RIDE uses essential browser storage only: session tokens, your language and theme choices, and consent records. Optional choices can be cleared in Settings.',
    'refundSummary': 'Eligible ticket refunds return to your DE RIDE wallet and apply to the base fare only. The backend verifies scan and arrival timing before a refund is approved.',
  },
  YO: {
    'In short': 'Ní ṣoki',
    'legalEnglishNote': 'Àlàyé kíkún tó wà ní isàlẹ̀ wà ní èdè Gẹ̀ẹ́sì. Ẹ̀dè Gẹ̀ẹ́sì ni ẹ̀dè tó ṣe àkóso.',
    'termsSummary': 'Ṣẹ̀dá àkọọ́lẹ̀ kan ṣoṣo kí o sì lo fún ipa tí a fọwọ́ sí nìkan. Má ṣe pín àlàyé wọlé rẹ. Àwọn ipa iṣẹ́ lè nilo ìjẹ́rìí orísirisi. Owó àti àdágbàsákè tẹ̀lé àwọn òfin tí a tẹ̀ jáde.',
    'privacySummary': 'A ń lo àlàyé àkọọ́lẹ̀, ìrìn àjò àti ẹ̀rọ láti ṣe ìwé àṣẹ, ààbò àti ìrànlọ́wọ́. Pínpín ipo jẹ́ àṣàyàn, a sì ń lo o nínú àwọn ìrìn àjò tó ṣe atilẹyin. O lè yí èdè, àwọ̀ àti ipo nínú Ètò.',
    'cookiesSummary': 'DE RIDE ń lo àmọ̀ọ́káfì pàtàkì nìkan: àmì wọlé, èdè àti àwọ̀ tí o yan, àti àkọọ́lẹ̀ àṣàyàn. O lè pa àwọn àṣàyàn tó jẹ́ kíkọ́ sílẹ̀ nínú Ètò.',
    'refundSummary': 'Àdágbàsákè tí ó yẹ padà sí Àpò owó DE RIDE, ó sì kan owo ìpilẹ̀ nìkan. Ẹ̀yọ̀ ń ṣàyẹ̀wò àkókò ṣíṣàyẹ̀wò àti dídé kí a tó fọwọ́ sí àdágbàsákè.',
  },
  HA: {
    'In short': 'A takaice',
    'legalEnglishNote': 'Cikakken bayanin da ke ƙasa yana cikin Turanci. Sigar Turanci ita ce ta zarce.',
    'termsSummary': 'Ƙirƙiri asusu ɗaya kuma yi amfani da shi kawai don matsayin da aka amince da kai. Kada ka raba bayanan shiga. Matsayin aiki na iya buƙatar tantancewa. Kuɗi da sake biya suna bin ƙa’idodin da aka buga.',
    'privacySummary': 'Muna amfani da bayanan asusu, tafiya da na’ura don yin booking, kayan aikin aminci da tallafi. Raba wuri zaɓin ne kuma ana amfani da shi kawai a tafiyoyin da ake goyan baya. Kana iya canza yare, jigogi da wuri a Saituna.',
    'cookiesSummary': 'DE RIDE yana amfani da ma’ajiyar burauza masu muhimmanci kawai: alamar shiga, yare da jigon da ka zaɓa, da bayanan yarda. Za ka iya share zaɓuɓɓuka a Saituna.',
    'refundSummary': 'Sake biyan tikiti da ya cancanta yana komawa zuwa Asusun DE RIDE kuma yana shafar kuɗin asali kawai. Tsarin yana duba lokacin duba tikiti da isowa kafin amincewa.',
  },
  IG: {
    'In short': 'Na nkenke',
    'legalEnglishNote': 'Nkọwa zuru ezu n’okpuru dị na Bekee. Ụdị Bekee bụ nke na-achị.',
    'termsSummary': 'Mepụta otu akaụntụ ma jiri ya naanị maka ọrụ akwadoro gị. Ekesịla nkọwa nbanye gị. Ọrụ arụmọrụ nwere ike icho nyocha. Ịkwụ ụgwọ na nkwụghachi na-eso iwu e bipụtara.',
    'privacySummary': 'Anyị na-eji akaụntụ, njem na data ngwaọrụ arụ ọrụ ịdeba, ngwa nchekwa na nkwado. Ikekọrịta ebe bụ nhọrọ ma na-eji ya naanị na njem akwadoro. Ị nwere ike ịgbanwe asụsụ, isiokwu na ebe na Ntọala.',
    'cookiesSummary': 'DE RIDE na-eji naanị nchekwa ihe nchọgharzi dị mkpa: akara nbanye, asụsụ na isiokwu ị họọrọ, na ndekọ nkwenye. Ị nwere ike ihichapụ nhọrọ na Ntọala.',
    'refundSummary': 'Nkwụghachi tikiti ruru eru na-alaghachi na Akpa ego DE RIDE ma na-emetụta naanị ego mbụ. Sistemụ na-enyocha oge nyocha tikiti na mbata tupu nkwado.',
  },
  PCM: {
    'In short': 'For short',
    'legalEnglishNote': 'The full policy wey dey below dey for English. English version na di one wey dey control.',
    'termsSummary': 'Create one account and use am only for di role wey dem approve for you. No share your login details. Operational roles fit need verification. Payment and refund dey follow di published rules.',
    'privacySummary': 'We dey use account, trip and device data to run bookings, safety tools and support. Location sharing dey optional and we dey use am only for supported trips. You fit change language, theme and location preference for Settings.',
    'cookiesSummary': 'DE RIDE dey use only essential browser storage: session token, your language and theme choice, and consent record. You fit clear optional choices for Settings.',
    'refundSummary': 'Refund wey qualify dey go back to your DE RIDE Wallet and dey apply to base fare only. Di backend dey verify scan and arrival time before dem approve refund.',
  },
};
