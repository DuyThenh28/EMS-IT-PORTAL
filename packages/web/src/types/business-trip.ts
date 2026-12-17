export type BtStatus =
  | "DRAFT"
  | "WAITING_FOR_APPROVAL"
  | "REQUEST_UPDATE"
  | "WAITING_FOR_ADMINISTRATIVE"
  | "CONFIRMED"
  | "REJECTED"
  | "CANCELLED"
  | "CANCEL_REQUESTED"
  | "RESCHEDULE_REQUESTED";

export type BtRegion = "NORTH" | "CENTRAL" | "SOUTHERN" | "ABROAD";
export type BtTransport = "FLIGHTS";
export type BtTicketClass = "ECONOMY" | "BUSINESS";
export type BtStayType = "PUBLIC_HOUSE" | "HOTEL" | "OFFICIAL_HOUSE";
export type BtStayProvince = "HP" | "HN" | "ĐN" | "VT" | "HCM";
export type BtChangeType = "UPDATE_SCHEDULE" | "CANCEL_TRIP";
export type BtFlightLeg = "DEPARTURE" | "RETURN" | "GENERAL";

export interface BusinessTripAdminAttachment {
  id: string;
  fileName: string;
  fileUrl: string;
  flightLeg: BtFlightLeg;
  itineraryId?: string | null;
  fileSize?: number | null;
  mimeType?: string | null;
  bookingCode?: string | null;
  flightNumber?: string | null;
  actualCost?: number | null;
  uploadedAt: string;
  uploadedBy: string;
  uploadedByEmail?: string | null;
}

export interface BusinessTripParticipant {
  id?: string;
  tripId?: string;
  userId?: string | null;
  employeeCode?: string | null;
  fullName: string;
  dateOfBirth?: string | null;
  businessEmail: string;
  phoneNumber?: string | null;
  jobTitle?: string | null;
  departmentName?: string | null;
  employeeRank?: string | null;
  costCenterCode?: string | null;
  haveVisa: boolean;
  passportNumber?: string | null;
  idCardNumber?: string | null;
  cccdExpiryDate?: string | null;
  lineManagerEmail?: string | null;
  deptHeadEmail?: string | null;
}

export interface BusinessTripEmployeeLookupResult {
  source?: "WORKDAY" | "HISTORY" | "MERGED";
  email: string;
  businessEmail: string;
  userId?: string | null;
  employeeCode?: string | null;
  fullName: string;
  dateOfBirth?: string | null;
  cccd?: string | null;
  idCardNumber?: string | null;
  cccdExpiryDate?: string | null;
  passportNumber?: string | null;
  haveVisa?: boolean;
  phoneNumber?: string | null;
  jobTitle?: string | null;
  departmentName?: string | null;
  departmentId?: string | null;
  employeeRank?: string | null;
  costCenterCode?: string | null;
  lineManagerEmail?: string | null;
  lineManagerName?: string | null;
  deptHeadEmail?: string | null;
  deptHeadName?: string | null;
  level3ApproverEmail?: string | null;
  level3ApproverName?: string | null;
  adminEmail?: string | null;
  adminName?: string | null;
  approvalLevels?: {
    level1?: { step: number; role: string; name?: string | null; email?: string | null };
    level2?: { step: number; role: string; name?: string | null; email?: string | null };
    level3?: { step: number; role: string; name?: string | null; email?: string | null };
    administrative?: { step: number; role: string; name?: string | null; email?: string | null };
  };
}

export interface BusinessTripItinerary {
  id?: string;
  tripId?: string;
  transport: BtTransport;
  ticketClass: BtTicketClass;
  fromLocation: string;
  toLocation: string;
  departureTime: string;
  isReturnTrip: boolean;
  passengerEmails: string[];
  flightCode?: string | null;
  pnr?: string | null;
  estimatedTime?: string | null;
  ticketNote?: string | null;
  ticketPrice?: number | string | null;
  ticketFileUrl?: string | null;
  provisionalFlightNumber?: string | null;
  provisionalDepartureTime?: string | null;
  provisionalNote?: string | null;
  bookingCode?: string | null;
  flightNumber?: string | null;
  actualCost?: number | string | null;
  adminNotes?: string | null;
  ticketAttachmentUrl?: string | null;
  note?: string | null;
  ticket?: {
    itineraryId: string;
    legIndex: number;
    isReturnTrip: boolean;
    fromLocation: string;
    toLocation: string;
    ticketClass: string;
    pnr: string;
    flightNo: string;
    airlineName?: string;
    departureTime: string;
    estimatedTime: string;
    flightDurationLabel?: string;
    estimatedArrivalTime?: string;
    arrivalDayOffset?: number;
    localArrivalHint?: string;
    price: number | null;
    ticketUrl: string;
    note: string;
    isIssued: boolean;
    passengers: Array<{
      id?: string;
      fullName: string;
      businessEmail: string;
      idCardNumber?: string;
      passportNumber?: string;
      cccdExpiryDate?: string;
    }>;
  };
}

export interface BusinessTripStay {
  id?: string;
  tripId?: string;
  stayType: BtStayType;
  province?: BtStayProvince | string | null;
  location: string;
  checkInDate: string;
  checkOutDate: string;
  totalNights: number;
  passengerEmails: string[];
  hotelPreferenceNote?: string | null;
  officialHouseBedId?: string | null;
  officialHouseBed?: {
    id: string;
    bedName: string;
    room?: {
      id: string;
      roomName: string;
      house?: {
        id: string;
        name: string;
        location: string;
        region: BtRegion;
      };
    };
  } | null;
  hotelName?: string | null;
  confirmedHotelName?: string | null;
  bookingCode?: string | null;
  budgetPerNight?: number | string | null;
  actualCost?: number | string | null;
  adminNotes?: string | null;
  note?: string | null;
}

export interface BusinessTripCarRequest {
  id?: string;
  tripId?: string;
  pickupPoint: string;
  dropoffPoint: string;
  startTime: string;
  endTime: string;
  numberOfPassengers: number;
  isRoundTrip: boolean;
  isOvernight: boolean;
  carMethod?: string | null;
  assignedCarNumber?: string | null;
  driverName?: string | null;
  driverPhone?: string | null;
  status?: string;
  adminNotes?: string | null;
}

export interface BusinessTripApprovalLog {
  id: string;
  tripId: string;
  step: number;
  stepName: string;
  actorId?: string | null;
  actorEmail: string;
  actorName: string;
  action: string;
  comment?: string | null;
  recordTime: string;
}

export interface BusinessTripChangeRequest {
  id: string;
  tripId: string;
  classify: BtChangeType;
  reason: string;
  requestedById: string;
  requestedBy?: {
    id: string;
    name: string;
    email: string;
  };
  status: string;
  adminNotes?: string | null;
  additionalCost: number | string;
  jsonFlow?: any;
  createdAt: string;
}

export interface BusinessTripSnapshot {
  capturedAt: string;
  capturedBy: { id: string; name: string; email: string };
  revisionReason: string;
  title: string;
  purpose: string | null;
  departmentId: string | null;
  costCenterCode: string | null;
  departureRegion: string;
  administrativeRegion: string;
  estimatePlaneCost: number;
  estimateHotelCost: number;
  estimateOtherCost: number;
  totalEstimateCost: number;
  hasCarBooking: boolean;
  carBookingNote: string | null;
  note: string | null;
  participants: Array<{
    fullName: string;
    businessEmail: string;
    employeeCode?: string | null;
    departmentName?: string | null;
    employeeRank?: string | null;
    idCardNumber?: string | null;
    passportNumber?: string | null;
  }>;
  itineraries: Array<{
    transport: string;
    ticketClass: string;
    fromLocation: string;
    toLocation: string;
    departureTime: string;
    isReturnTrip: boolean;
    passengerEmails: string[];
  }>;
  stays: Array<{
    stayType: string;
    location: string;
    checkIn: string;
    checkOut: string;
    nights: number;
    hotelName?: string | null;
    budgetPerNight?: number | null;
    passengerEmails: string[];
  }>;
  carRequests: Array<{
    pickupPoint: string;
    dropoffPoint: string;
    pickupTime: string;
    dropoffTime: string;
    passengerCount: number;
    isRoundTrip: boolean;
  }>;
}

export interface BusinessTripRequest {
  id: string;
  code: string;
  requestKey?: string;
  title: string;
  purpose?: string | null;
  departmentId?: string | null;
  department?: {
    id: string;
    displayName?: string;
    slug?: string;
  } | null;
  costCenterCode?: string | null;
  departureRegion: BtRegion;
  administrativeRegion: BtRegion;
  status: BtStatus;
  currentStep: number;
  totalSteps: number;
  provisionalTicketSentAt?: string | null;
  calendarEventId?: string | null;
  adminAttachments?: BusinessTripAdminAttachment[] | null;
  adminUploadedAt?: string | null;
  cancelReason?: string | null;
  rescheduleReason?: string | null;
  cancelRequestedAt?: string | null;
  rescheduleRequestedAt?: string | null;
  actionApprovedBy?: string | null;
  actionApprovedAt?: string | null;
  previousStatus?: string | null;
  revisionReason?: string | null;
  previousSnapshot?: BusinessTripSnapshot | null;
  isResubmitted?: boolean;
  resubmittedAt?: string | null;
  requesterId: string;
  requester?: {
    id: string;
    name: string;
    email: string;
    role?: string;
    departmentId?: string | null;
    department?: {
      id: string;
      displayName?: string;
      slug?: string;
    } | null;
    manager?: {
      id: string;
      name: string;
      email: string;
    } | null;
  };
  createdById: string;
  creator?: {
    id: string;
    name: string;
    email: string;
  };
  estimatePlaneCost: number | string;
  estimateHotelCost: number | string;
  estimateOtherCost: number | string;
  totalEstimateCost: number | string;
  actualCost: number | string;
  totalCostNote?: string | null;
  foreignTripFormUrl?: string | null;
  hasCarBooking: boolean;
  carBookingNote?: string | null;
  note?: string | null;
  createdAt: string;
  updatedAt: string;
  participants: BusinessTripParticipant[];
  itineraries: BusinessTripItinerary[];
  stays: BusinessTripStay[];
  carRequests: BusinessTripCarRequest[];
  approvalLogs?: BusinessTripApprovalLog[];
  changeRequests?: BusinessTripChangeRequest[];
  expenseClaims?: BusinessTripExpenseClaim[];
  /** Backend tính sẵn: người xem hiện tại có được duyệt bước hiện tại không (chỉ có ở GET /business-trips/:id). */
  viewerCanApprove?: boolean;
}

export interface OfficialHouseBed {
  id: string;
  bedName: string;
  isBookable: boolean;
  stays?: Array<{
    id: string;
    checkInDate: string;
    checkOutDate: string;
    passengerEmails: string[];
  }>;
}

export interface OfficialHouseRoom {
  id: string;
  roomName: string;
  capacity: number;
  isBookable: boolean;
  beds: OfficialHouseBed[];
}

export interface OfficialHouse {
  id: string;
  name: string;
  region: BtRegion;
  address: string;
  location: string;
  totalArea?: string | null;
  facilities?: string | null;
  description?: string | null;
  isActive: boolean;
  rooms: OfficialHouseRoom[];
}

export interface BtBudgetPolicy {
  id: string;
  employeeRank: string;
  maxBudgetPerNight?: number | string | null;
  typeCost: string;
  currency: string;
  note?: string | null;
}

// ── Business Trip Phase 8: Expense Claims (Tạm ứng & Quyết toán) ───────────
export type BusinessTripExpenseStatus =
  | "DRAFT"
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "REJECTED"
  | "PAID";

export type BusinessTripExpenseCategory =
  | "FLIGHT"
  | "HOTEL"
  | "PUBLIC_HOUSE"
  | "TAXI"
  | "MEAL_ALLOWANCE"
  | "OTHER";

export interface BusinessTripExpenseItem {
  id?: string;
  claimId?: string;
  category: BusinessTripExpenseCategory;
  amount: number;
  currency?: string;
  invoiceNumber?: string | null;
  invoiceDate?: string | null;
  attachmentUrl?: string | null;
  note?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface BusinessTripExpenseClaim {
  id: string;
  tripId: string;
  status: BusinessTripExpenseStatus;
  advanceAmount: number;
  totalActualAmount: number;
  netSettlementAmount: number;
  currency: string;
  notes?: string | null;
  rejectionReason?: string | null;
  submittedById?: string | null;
  submittedBy?: { id: string; name: string; email: string } | null;
  submittedAt?: string | null;
  reviewedById?: string | null;
  reviewedBy?: { id: string; name: string; email: string } | null;
  reviewedAt?: string | null;
  paidAt?: string | null;
  items: BusinessTripExpenseItem[];
  createdAt?: string;
  updatedAt?: string;
}
