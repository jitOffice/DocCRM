import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'doccrm:is-public';

export const Public = (): ClassDecorator & MethodDecorator =>
  SetMetadata(IS_PUBLIC_KEY, true) as ClassDecorator & MethodDecorator;
