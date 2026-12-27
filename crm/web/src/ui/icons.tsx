import {
  Activity, Anchor, Archive, Award, Banknote, Bell, BookOpen, Box, Briefcase, Bug, Building2, Bus, Calendar, Camera, Car, CheckCircle2, ClipboardList, Clock, Coffee, Compass, CreditCard, Database, Dumbbell, Factory, FileText, Flag, Folder, Gem, Gift, Globe, GraduationCap, Hammer, Handshake, Heart, HeartPulse, Home, Hotel, Key, Landmark, Laptop, Leaf, LifeBuoy, Lightbulb, Link, Map as MapIcon, MapPin, Megaphone, Mic, Music, Package, PawPrint, Phone, Plane, Plug, Receipt, Rocket, Scale, Scissors, Server, Shield, ShoppingCart, Sprout, Star, Stethoscope, Store, Sun, Target, Ticket, Trophy, Truck, User, UserPlus, Users, Utensils, Video, Wrench, Zap, type LucideIcon,
} from 'lucide-react';

/** Icons that modules, web tabs and buttons can use. */
export const ICONS: Record<string, LucideIcon> = {
  'user-plus': UserPlus, user: User, users: Users, building: Building2, handshake: Handshake, 'check-circle': CheckCircle2, calendar: Calendar, phone: Phone, megaphone: Megaphone, package: Package, book: BookOpen, 'file-text': FileText, clipboard: ClipboardList, receipt: Receipt, truck: Truck, cart: ShoppingCart, 'life-buoy': LifeBuoy, lightbulb: Lightbulb,
  box: Box, briefcase: Briefcase, folder: Folder, star: Star, heart: Heart, flag: Flag, target: Target, trophy: Trophy, award: Award, rocket: Rocket, zap: Zap, gift: Gift, gem: Gem, key: Key, shield: Shield, home: Home, hotel: Hotel, store: Store, factory: Factory, bank: Landmark, map: MapIcon, pin: MapPin, globe: Globe, compass: Compass, plane: Plane, car: Car, bus: Bus, anchor: Anchor,
  wrench: Wrench, hammer: Hammer, scissors: Scissors, plug: Plug, laptop: Laptop, server: Server, database: Database, bug: Bug, camera: Camera, video: Video, mic: Mic, music: Music, money: Banknote, card: CreditCard, scale: Scale, ticket: Ticket, clock: Clock, bell: Bell, archive: Archive, link: Link, activity: Activity,
  school: GraduationCap, health: HeartPulse, doctor: Stethoscope, gym: Dumbbell, food: Utensils, coffee: Coffee, leaf: Leaf, sprout: Sprout, pet: PawPrint, sun: Sun,
};
export const Icon = ({ name, size = 17 }: { name: string; size?: number }) => { const I = ICONS[name] ?? Box; return <I size={size} strokeWidth={1.8} aria-hidden />; };
