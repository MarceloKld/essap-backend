import { SetMetadata } from '@nestjs/common';

export const CLE_PROTEGEE = 'route-protegee-par-le-mode-protection';

/** Marque une route (ou tout un contrôleur) comme « portail public » : le mode protection peut la limiter ou la bloquer. */
export const Protegee = (): ClassDecorator & MethodDecorator => SetMetadata(CLE_PROTEGEE, true);