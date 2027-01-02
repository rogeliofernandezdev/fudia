import adjustmentsHorizontal from "@tabler/icons/outline/adjustments-horizontal.svg?raw";
import armchair from "@tabler/icons/outline/armchair.svg?raw";
import arrowLeft from "@tabler/icons/outline/arrow-left.svg?raw";
import arrowRight from "@tabler/icons/outline/arrow-right.svg?raw";
import arrowUpRight from "@tabler/icons/outline/arrow-up-right.svg?raw";
import bellRinging from "@tabler/icons/outline/bell-ringing.svg?raw";
import bolt from "@tabler/icons/outline/bolt.svg?raw";
import bowlChopsticks from "@tabler/icons/outline/bowl-chopsticks.svg?raw";
import brain from "@tabler/icons/outline/brain.svg?raw";
import brandWhatsapp from "@tabler/icons/outline/brand-whatsapp.svg?raw";
import broadcast from "@tabler/icons/outline/broadcast.svg?raw";
import buildingCommunity from "@tabler/icons/outline/building-community.svg?raw";
import buildingStore from "@tabler/icons/outline/building-store.svg?raw";
import burger from "@tabler/icons/outline/burger.svg?raw";
import cashRegister from "@tabler/icons/outline/cash-register.svg?raw";
import chartBar from "@tabler/icons/outline/chart-bar.svg?raw";
import check from "@tabler/icons/outline/check.svg?raw";
import checks from "@tabler/icons/outline/checks.svg?raw";
import chefHat from "@tabler/icons/outline/chef-hat.svg?raw";
import chevronDown from "@tabler/icons/outline/chevron-down.svg?raw";
import clock from "@tabler/icons/outline/clock.svg?raw";
import coffee from "@tabler/icons/outline/coffee.svg?raw";
import cpu from "@tabler/icons/outline/cpu.svg?raw";
import deviceMobileCheck from "@tabler/icons/outline/device-mobile-check.svg?raw";
import deviceTablet from "@tabler/icons/outline/device-tablet.svg?raw";
import devices from "@tabler/icons/outline/devices.svg?raw";
import externalLink from "@tabler/icons/outline/external-link.svg?raw";
import fileCertificate from "@tabler/icons/outline/file-certificate.svg?raw";
import fish from "@tabler/icons/outline/fish.svg?raw";
import flame from "@tabler/icons/outline/flame.svg?raw";
import glassCocktail from "@tabler/icons/outline/glass-cocktail.svg?raw";
import layersIntersect from "@tabler/icons/outline/layers-intersect.svg?raw";
import mail from "@tabler/icons/outline/mail.svg?raw";
import mapPin from "@tabler/icons/outline/map-pin.svg?raw";
import menu2 from "@tabler/icons/outline/menu-2.svg?raw";
import message2 from "@tabler/icons/outline/message-2.svg?raw";
import messageChatbot from "@tabler/icons/outline/message-chatbot.svg?raw";
import moon from "@tabler/icons/outline/moon.svg?raw";
import moped from "@tabler/icons/outline/moped.svg?raw";
import packages from "@tabler/icons/outline/packages.svg?raw";
import pizza from "@tabler/icons/outline/pizza.svg?raw";
import playerPause from "@tabler/icons/outline/player-pause.svg?raw";
import playerPlay from "@tabler/icons/outline/player-play.svg?raw";
import qrcode from "@tabler/icons/outline/qrcode.svg?raw";
import receipt from "@tabler/icons/outline/receipt.svg?raw";
import receiptTax from "@tabler/icons/outline/receipt-tax.svg?raw";
import scale from "@tabler/icons/outline/scale.svg?raw";
import shieldCheck from "@tabler/icons/outline/shield-check.svg?raw";
import shieldLock from "@tabler/icons/outline/shield-lock.svg?raw";
import shoppingBag from "@tabler/icons/outline/shopping-bag.svg?raw";
import soup from "@tabler/icons/outline/soup.svg?raw";
import sparkles from "@tabler/icons/outline/sparkles.svg?raw";
import sun from "@tabler/icons/outline/sun.svg?raw";
import toolsKitchen2 from "@tabler/icons/outline/tools-kitchen-2.svg?raw";
import users from "@tabler/icons/outline/users.svg?raw";
import wallet from "@tabler/icons/outline/wallet.svg?raw";
import wand from "@tabler/icons/outline/wand.svg?raw";
import world from "@tabler/icons/outline/world.svg?raw";
import x from "@tabler/icons/outline/x.svg?raw";

export const tablerIcons = {
  "adjustments-horizontal": adjustmentsHorizontal,
  armchair,
  "arrow-left": arrowLeft,
  "arrow-right": arrowRight,
  "arrow-up-right": arrowUpRight,
  "bell-ringing": bellRinging,
  bolt,
  "bowl-chopsticks": bowlChopsticks,
  brain,
  "brand-whatsapp": brandWhatsapp,
  broadcast,
  "building-community": buildingCommunity,
  "building-store": buildingStore,
  burger,
  "cash-register": cashRegister,
  "chart-bar": chartBar,
  check,
  checks,
  "chef-hat": chefHat,
  "chevron-down": chevronDown,
  clock,
  coffee,
  cpu,
  "device-mobile-check": deviceMobileCheck,
  "device-tablet": deviceTablet,
  devices,
  "external-link": externalLink,
  "file-certificate": fileCertificate,
  fish,
  flame,
  "glass-cocktail": glassCocktail,
  "layers-intersect": layersIntersect,
  mail,
  "map-pin": mapPin,
  "menu-2": menu2,
  "message-2": message2,
  "message-chatbot": messageChatbot,
  moon,
  moped,
  packages,
  pizza,
  "player-pause": playerPause,
  "player-play": playerPlay,
  qrcode,
  receipt,
  "receipt-tax": receiptTax,
  scale,
  "shield-check": shieldCheck,
  "shield-lock": shieldLock,
  "shopping-bag": shoppingBag,
  soup,
  sparkles,
  sun,
  "tools-kitchen-2": toolsKitchen2,
  users,
  wallet,
  wand,
  world,
  x,
} as const;

export type IconName = keyof typeof tablerIcons;
