export interface AirlineIataInfo {
  iataCode: string;
  name: string;
}

/** IATA two-character commercial airline codes used by Business Trip. */
const PRIORITY_AIRLINES: Record<string, string> = {
  "0V": "VASCO", "3K": "Jetstar Asia", "5J": "Cebu Pacific", "6E": "IndiGo", "7C": "Jeju Air", "9C": "Spring Airlines",
  "AK": "AirAsia", "AF": "Air France", "AA": "American Airlines", "BA": "British Airways", "BR": "EVA Air", "CA": "Air China",
  "CI": "China Airlines", "CZ": "China Southern Airlines", "CX": "Cathay Pacific", "DL": "Delta Air Lines", "EK": "Emirates", "EY": "Etihad Airways",
  "FD": "Thai AirAsia", "J2": "Azerbaijan Airlines", "JQ": "Jetstar", "JL": "Japan Airlines", "KE": "Korean Air", "LH": "Lufthansa",
  "MH": "Malaysia Airlines", "MU": "China Eastern Airlines", "NH": "All Nippon Airways", "OZ": "Asiana Airlines", "QF": "Qantas", "QH": "Bamboo Airways",
  "QR": "Qatar Airways", "SQ": "Singapore Airlines", "TG": "Thai Airways", "TK": "Turkish Airlines", "TR": "Scoot", "UA": "United Airlines",
  "VN": "Vietnam Airlines", "VJ": "VietJet Air", "VU": "Vietravel Airlines", "BL": "Pacific Airlines", "OM": "MIAT Mongolian Airlines",
};

export const AIRLINES_IATA: Record<string, string> = {
  "0V": "VASCO", "3K": "Jetstar Asia", "3U": "Sichuan Airlines", "5J": "Cebu Pacific",
  "6E": "IndiGo", "7C": "Jeju Air", "9C": "Spring Airlines", "9W": "Jet Airways",
  "A3": "Aegean Airlines", "AA": "American Airlines", "AC": "Air Canada", "AD": "Azul Brazilian Airlines",
  "AF": "Air France", "AI": "Air India", "AK": "AirAsia", "AM": "Aeromexico",
  "AS": "Alaska Airlines", "AT": "Royal Air Maroc", "AV": "Avianca", "AY": "Finnair",
  "B6": "JetBlue", "BA": "British Airways", "BC": "Skymark Airlines", "BG": "Biman Bangladesh Airlines",
  "BI": "Royal Brunei Airlines", "BL": "Pacific Airlines", "BR": "EVA Air", "BX": "Air Busan",
  "CA": "Air China", "CI": "China Airlines", "CM": "Copa Airlines", "CZ": "China Southern Airlines",
  "D7": "AirAsia X", "DD": "Nok Air", "DL": "Delta Air Lines", "E5": "Air Arabia Egypt",
  "EK": "Emirates", "ET": "Ethiopian Airlines", "EY": "Etihad Airways", "F9": "Frontier Airlines",
  "FD": "Thai AirAsia", "FM": "Shanghai Airlines", "FR": "Ryanair", "G3": "GOL Linhas Aereas",
  "G4": "Allegiant Air", "GA": "Garuda Indonesia", "GF": "Gulf Air", "HA": "Hawaiian Airlines",
  "HB": "Greater Bay Airlines", "HO": "Juneyao Airlines", "HU": "Hainan Airlines", "HX": "Hong Kong Airlines",
  "HY": "Uzbekistan Airways", "IB": "Iberia", "ID": "Batik Air Indonesia", "IG": "Ita Airways",
  "IT": "Tigerair Taiwan", "IW": "Wings Air", "J2": "Azerbaijan Airlines", "JQ": "Jetstar",
  "JT": "Lion Air", "JX": "STARLUX Airlines", "KA": "Cathay Dragon", "K6": "Cambodia Angkor Air",
  "KC": "Air Astana", "KE": "Korean Air", "KL": "KLM Royal Dutch Airlines", "KQ": "Kenya Airways",
  "LJ": "Jin Air", "LO": "LOT Polish Airlines", "LA": "LATAM Airlines", "LH": "Lufthansa",
  "LX": "Swiss International Air Lines", "LY": "El Al Israel Airlines", "MF": "XiamenAir", "MH": "Malaysia Airlines",
  "MM": "Peach Aviation", "MS": "EgyptAir", "MU": "China Eastern Airlines", "NH": "All Nippon Airways",
  "NK": "Spirit Airlines", "NO": "Neos", "NZ": "Air New Zealand", "OD": "Batik Air Malaysia",
  "OM": "MIAT Mongolian Airlines", "OS": "Austrian Airlines", "OZ": "Asiana Airlines", "PC": "Pegasus Airlines",
  "PG": "Bangkok Airways", "PK": "Pakistan International Airlines", "PR": "Philippine Airlines", "PS": "Ukraine International Airlines",
  "QF": "Qantas", "QG": "Citilink", "QH": "Bamboo Airways", "QR": "Qatar Airways",
  "QV": "Lao Airlines", "QZ": "Indonesia AirAsia", "RJ": "Royal Jordanian", "RS": "Air Seoul",
  "SA": "South African Airways", "SB": "Aircalin", "SK": "Scandinavian Airlines", "SL": "Thai Lion Air",
  "SN": "Brussels Airlines", "SQ": "Singapore Airlines", "SU": "Aeroflot", "SV": "Saudia",
  "TG": "Thai Airways", "TK": "Turkish Airlines", "TR": "Scoot", "TW": "T'way Air",
  "UA": "United Airlines", "UK": "Vistara", "UL": "SriLankan Airlines", "UO": "HK Express",
  "U2": "easyJet", "VA": "Virgin Australia", "VN": "Vietnam Airlines", "VS": "Virgin Atlantic",
  "VU": "Vietravel Airlines", "VY": "Vueling", "W6": "Wizz Air", "WN": "Southwest Airlines",
  "WS": "WestJet", "XQ": "SunExpress", "Y5": "Golden Myanmar Airlines", "Z2": "Philippines AirAsia",
  "ZE": "Eastar Jet",
};

export function resolveAirlineFromFlightCode(flightCode: string | null | undefined): AirlineIataInfo | null {
  const value = String(flightCode ?? "")
    .replace(/[\s​-‍﻿]+/g, "")
    .replace(/-/g, "")
    .toUpperCase();
  const match = value.match(/^([A-Z0-9]{2})\d{1,4}[A-Z]?$/);
  if (!match) return null;
  const iataCode = match[1];
  const name = PRIORITY_AIRLINES[iataCode] || AIRLINES_IATA[iataCode];
  return name ? { iataCode, name } : null;
}
