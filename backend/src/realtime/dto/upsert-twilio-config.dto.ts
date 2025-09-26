import { IsInt, IsObject, IsString, Min, MinLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

class EncryptionEnvelopeDto {
  @IsString()
  @MinLength(1)
  iv!: string;

  @IsString()
  @MinLength(1)
  ciphertext!: string;

  @IsString()
  @MinLength(1)
  tag!: string;

  @IsString()
  @MinLength(1)
  salt!: string;

  @IsInt()
  @Min(1)
  iterations!: number;
}

export class UpsertTwilioConfigDto {
  @IsObject()
  @ValidateNested()
  @Type(() => EncryptionEnvelopeDto)
  credentials!: EncryptionEnvelopeDto;

  @IsString()
  @MinLength(6)
  passphrase!: string;
}
