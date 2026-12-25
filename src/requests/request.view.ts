import type { AuthUser } from '../common/auth-user';
import type { ServiceRequest } from '../database/schema';
import type { RequestResponseDto } from './dto/request-response.dto';

// Show customer id only to the customer or assigned provider.
export function toRequestView(request: ServiceRequest, viewer: AuthUser): RequestResponseDto {
  const related = request.customerId === viewer.id || request.providerId === viewer.id;
  return {
    id: request.id,
    customerId: related ? request.customerId : undefined,
    providerId: request.providerId,
    pickup: { lat: request.pickupLat, lng: request.pickupLng },
    destination: { lat: request.destinationLat, lng: request.destinationLng },
    status: request.status,
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
  };
}
