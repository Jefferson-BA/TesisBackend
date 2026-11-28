import { IsInt, IsUUID, Max, Min } from 'class-validator';

export class CartQuantityDto {
  @IsInt()
  @Min(1)
  @Max(2147483647)
  quantity!: number;
}

export class CreateCartDto extends CartQuantityDto {
  @IsUUID()
  productId!: string;
}
