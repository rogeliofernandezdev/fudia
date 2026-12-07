import {
  IconAlertTriangle, IconArmchair, IconArrowBackUp, IconArrowsExchange, IconBan, IconBell, IconBike,
  IconApps, IconBowlSpoon, IconBox, IconBuilding, IconBuildingStore, IconBulb, IconCalendar, IconCash, IconCashRegister, IconChartBar, IconClockDollar,
  IconChartPie, IconCheck, IconChefHat, IconChevronDown, IconChevronLeft, IconChevronRight, IconChevronUp, IconCircleArrowRight, IconCircleCheck,
  IconCircleMinus, IconCircleX, IconClipboardCheck, IconClipboardList, IconClock, IconContract, IconCreditCard, IconCup,
  IconDeviceDesktop, IconDeviceFloppy, IconDeviceMobile, IconDownload, IconEye, IconEyeOff, IconFileInvoice, IconFilter, IconGauge,
  IconHeart, IconHourglass, IconIceCream2, IconId, IconInfoCircle, IconKey, IconLayout, IconLayoutBoardSplit, IconLayoutGrid,
  IconLayoutSidebarLeftCollapse, IconLayoutSidebarLeftExpand, IconLink, IconLock, IconLogin, IconLogout, IconMail,
  IconMapPin, IconMenu2, IconMessageCircle, IconMinus, IconNote, IconNotebook, IconPackages, IconPencil, IconPercentage,
  IconListCheck, IconMessageChatbot, IconPhone, IconPlug, IconPlus, IconPower, IconQrcode, IconReceipt, IconReceiptTax, IconRefresh, IconRoute, IconSalad, IconSearch,
  IconSend, IconSettings, IconShare, IconShoppingBag, IconShoppingCart, IconSoup, IconStack2, IconStar, IconTag,
  IconToggleLeftFilled, IconToggleRightFilled, IconToolsKitchen2, IconTrash, IconTruck, IconUpload, IconUser, IconUserCheck,
  IconUsers, IconVolume, IconWallet, IconX, IconArrowUpRight, IconArrowDownRight, IconFlame, IconChecks, IconMotorbike, IconBrandWhatsapp, IconBrandAndroid, IconBrandApple, IconHandStop, IconClockExclamation, IconCalendarX, IconDashboard, IconShoppingBagCheck, IconCalendarEvent, IconPackage, IconTrendingUp, IconSpeakerphone, IconShieldLock, IconListDetails, type Icon as TablerIcon,
} from "@tabler/icons-react";

export type IconName = "info"|"grid"|"sales"|"receipt"|"menu"|"utensils"|"chefHat"|"cookingPot"|"kitchen"|"combo"|"stock"|"truck"|"users"|"store"|"settings"|"search"|"bell"|"plus"|"minus"|"chevron"|"chevronLeft"|"chevronUp"|"chevronDown"|"filter"|"download"|"upload"|"alert"|"check"|"clock"|"box"|"logout"|"eye"|"eyeOff"|"lock"|"mail"|"edit"|"power"|"toggleOn"|"toggleOff"|"circleCheck"|"circleMinus"|"circleSlash"|"save"|"refresh"|"close"|"panelCollapse"|"panelExpand"|"qr"|"share"|"trash"|"arrowRightCircle"|"payment"|"cancel"|"availability"|"ledger"|"building"|"contract"|"mapPin"|"userCheck"|"register"|"orders"|"tables"|"layout"|"cash"|"calendar"|"phone"|"kiosk"|"gauge"|"cart"|"route"|"link"|"bike"|"user"|"heart"|"star"|"badge"|"tag"|"wallet"|"pie"|"phoneApp"|"percent"|"tax"|"layers"|"plug"|"chat"|"login"|"key"|"lightbulb"|"undo"|"transfer"|"invoice"|"dish"|"note"|"send"|"shoppingBag"|"salad"|"dessert"|"drink"|"arrowUpRight"|"arrowDownRight"|"flame"|"checks"|"motorbike"|"whatsapp"|"cashShift"|"apps"|"checklist"|"chatbot"|"android"|"apple"|"volume"|"hourglass"|"handStop"|"clockAlert"|"calendarX"|"dashboard"|"shoppingBagCheck"|"menuBook"|"calendarEvent"|"package"|"trendingUp"|"speakerphone"|"shieldLock"|"serviceBell";
/** Tamaños homologados: 14 junto a texto de 12–13 px, 16 en chips y pestañas, 18 en acciones, 20 en navegación, 24 en estados vacíos. */
export type IconSize=14|16|18|20|24|28|32|36|40|48;

/**
 * Set único del sistema, dibujado con Tabler Icons (MIT): retícula de 24 px,
 * trazo de 1.75 y extremos redondeados en todos los glifos. Los iconos son
 * monocromos y heredan `currentColor`; el color de identidad lo aporta
 * `IconTile`, nunca el propio trazo. Las pantallas usan solo los nombres de
 * `IconName`, de modo que cambiar un glifo se hace únicamente aquí.
 */
const glyphs: Record<Exclude<IconName,"serviceBell">, TablerIcon> = {
  // Glifos Tabler que usa el menú de Dinely (2026-12-05) para las secciones equivalentes.
  dashboard:IconDashboard, shoppingBagCheck:IconShoppingBagCheck, menuBook:IconNotebook, calendarEvent:IconCalendarEvent, package:IconPackage,
  trendingUp:IconTrendingUp, speakerphone:IconSpeakerphone, shieldLock:IconShieldLock,
  cashShift:IconClockDollar, apps:IconApps, checklist:IconListCheck, chatbot:IconMessageChatbot,
  info:IconInfoCircle, grid:IconLayoutGrid, sales:IconChartBar, receipt:IconReceipt, menu:IconMenu2,
  utensils:IconToolsKitchen2, chefHat:IconChefHat, cookingPot:IconSoup, kitchen:IconSoup, combo:IconLayoutBoardSplit,
  stock:IconPackages, truck:IconTruck, users:IconUsers, store:IconBuildingStore, settings:IconSettings, search:IconSearch,
  bell:IconBell, plus:IconPlus, minus:IconMinus, chevron:IconChevronRight, chevronLeft:IconChevronLeft, chevronUp:IconChevronUp, chevronDown:IconChevronDown, filter:IconFilter,
  download:IconDownload, upload:IconUpload, alert:IconAlertTriangle, check:IconCheck, clock:IconClock, hourglass:IconHourglass, box:IconBox,
  logout:IconLogout, eye:IconEye, eyeOff:IconEyeOff, lock:IconLock, mail:IconMail, edit:IconPencil, power:IconPower,
  toggleOn:IconToggleRightFilled, toggleOff:IconToggleLeftFilled, circleCheck:IconCircleCheck, circleMinus:IconCircleMinus,
  circleSlash:IconBan, save:IconDeviceFloppy, refresh:IconRefresh, close:IconX, panelCollapse:IconLayoutSidebarLeftCollapse,
  panelExpand:IconLayoutSidebarLeftExpand, qr:IconQrcode, share:IconShare, trash:IconTrash,
  arrowRightCircle:IconCircleArrowRight, payment:IconCreditCard, cancel:IconCircleX, availability:IconClipboardCheck,
  ledger:IconListDetails, building:IconBuilding, contract:IconContract, mapPin:IconMapPin, userCheck:IconUserCheck,
  register:IconCashRegister, orders:IconClipboardList, tables:IconArmchair, layout:IconLayout, cash:IconCash,
  calendar:IconCalendar, calendarX:IconCalendarX, handStop:IconHandStop, clockAlert:IconClockExclamation, phone:IconPhone, kiosk:IconDeviceDesktop, gauge:IconGauge, cart:IconShoppingCart, route:IconRoute,
  link:IconLink, bike:IconBike, user:IconUser, heart:IconHeart, star:IconStar, badge:IconId, tag:IconTag, wallet:IconWallet,
  pie:IconChartPie, phoneApp:IconDeviceMobile, android:IconBrandAndroid, apple:IconBrandApple, percent:IconPercentage, tax:IconReceiptTax, layers:IconStack2, plug:IconPlug,
  chat:IconMessageCircle, login:IconLogin, key:IconKey, lightbulb:IconBulb, undo:IconArrowBackUp,
  transfer:IconArrowsExchange, invoice:IconFileInvoice, dish:IconBowlSpoon, note:IconNote, send:IconSend,
  shoppingBag:IconShoppingBag, salad:IconSalad, dessert:IconIceCream2, drink:IconCup,
  arrowUpRight:IconArrowUpRight, arrowDownRight:IconArrowDownRight, flame:IconFlame, checks:IconChecks, motorbike:IconMotorbike, whatsapp:IconBrandWhatsapp,
  volume:IconVolume,
};

export function Icon({name,size=20,className}:{name:IconName,size?:IconSize;className?:string}) {
  // Campana de servicio aprobada para «Por entregar»; misma retícula y trazo del set.
  if(name==="serviceBell")return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}><path d="M3 20h18M5 16a7 7 0 0 1 14 0v1H5zM12 6v3M10 6h4"/></svg>;
  const Glyph=glyphs[name];
  return <Glyph size={size} stroke={1.75} aria-hidden="true" className={className}/>;
}
