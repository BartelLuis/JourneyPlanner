export interface Area {
  name?: string
  adminLevel?: number
}

export interface Match {
  type: 'STOP' | 'ADDRESS' | 'PLACE'
  name: string
  id: string
  lat: number
  lon: number
  level?: number
  zip?: string
  country?: string
  areas?: Area[]
  importance?: number
  modes?: string[]
}

export interface Place {
  name: string
  stopId?: string
  importance?: number
  lat: number
  lon: number
  level?: number
  tz?: string
  arrival?: string
  departure?: string
  scheduledArrival?: string
  scheduledDeparture?: string
  scheduledTrack?: string
  track?: string
  stopCode?: string
  vertexType?: 'NORMAL' | 'BIKESHARE' | 'TRANSIT'
  pickupType?: 'NORMAL' | 'NOT_ALLOWED'
  dropoffType?: 'NORMAL' | 'NOT_ALLOWED'
  cancelled?: boolean
  arrivalTimestampReason?: string
  departureTimestampReason?: string
  modes?: string[]
}

export type RealtimeTimestampReason =
  | 'NO_RT_DATA'
  | 'INCONSISTENT_RT'
  | 'OBSERVED'
  | 'PROPAGATED'
  | 'PREDICTED'

export interface StopTime {
  place: Place
  mode: string
  realTime: boolean
  headsign?: string
  tripFrom: Place
  tripTo: Place
  agencyId?: string
  agencyName?: string
  agencyUrl?: string
  tripId: string
  routeId?: string
  routeShortName?: string
  routeLongName?: string
  tripShortName?: string
  displayName?: string
  previousStops?: Place[]
  nextStops?: Place[]
  pickupDropoffType?: 'NORMAL' | 'NOT_ALLOWED'
  cancelled?: boolean
  tripCancelled?: boolean
}

export interface StopTimesResponse {
  stopTimes: StopTime[]
  place: Place
  previousPageCursor: string | null
  nextPageCursor: string | null
}

export interface EncodedPolyline {
  points: string
  precision: number
  length: number
}

export interface Leg {
  mode: string
  from: Place
  to: Place
  duration?: number
  startTime?: string
  endTime?: string
  scheduledStartTime?: string
  scheduledEndTime?: string
  realTime?: boolean
  scheduled?: boolean
  distance?: number
  interlineWithPreviousLeg?: boolean
  headsign?: string
  tripFrom?: Place
  tripTo?: Place
  routeColor?: string
  routeTextColor?: string
  agencyId?: string
  agencyName?: string
  tripId?: string
  routeShortName?: string
  routeLongName?: string
  tripShortName?: string
  displayName?: string
  cancelled?: boolean
  intermediateStops?: Place[]
  legGeometry?: EncodedPolyline
  alerts?: unknown[]
}

export interface Itinerary {
  duration: number
  startTime?: string
  endTime?: string
  transfers?: number
  id?: string
  legs: Leg[]
}

export interface PlanResponse {
  requestParameters?: Record<string, unknown>
  from?: Place
  to?: Place
  direct?: Itinerary[]
  itineraries?: Itinerary[]
  previousPageCursor: string | null
  nextPageCursor: string | null
}

export interface TripInfo {
  tripId: string
  displayName?: string
}

export interface TripSegment {
  trips: TripInfo[]
  routeColor?: string
  mode: string
  distance: number
  from: Place
  to: Place
  departure?: string
  arrival?: string
  scheduledDeparture?: string
  scheduledArrival?: string
  realTime?: boolean
  polyline: string
}
