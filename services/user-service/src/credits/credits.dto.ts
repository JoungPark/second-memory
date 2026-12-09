import {
  CREDIT_ACTION_KINDS,
  type ChargeCreditRequest,
  type CreditActionKind,
  type RefundCreditRequest,
} from '@second-memory/shared-types';
import { IsIn, IsUUID } from 'class-validator';

export class RefundCreditDto implements RefundCreditRequest {
  @IsUUID()
  chargeId!: string;
}

export class ChargeCreditDto extends RefundCreditDto implements ChargeCreditRequest {
  @IsIn(CREDIT_ACTION_KINDS)
  kind!: CreditActionKind;
}
