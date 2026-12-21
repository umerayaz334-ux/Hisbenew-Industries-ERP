from datetime import datetime

from pydantic import BaseModel, Field, constr, field_validator
import re


class ServiceTakerProfileUpdate(BaseModel):
    model_config = {"extra": "forbid"}
    contact_name: str = Field(min_length=1, max_length=200)
    email: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=100)
    billing_address: str | None = Field(default=None, max_length=2000)

    @field_validator("contact_name", "email", "phone", "billing_address", mode="before")
    @classmethod
    def trim_text(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("email")
    @classmethod
    def valid_email(cls, value):
        if not value:
            return None
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value):
            raise ValueError("Enter a valid email address.")
        return value


class ServiceTakerPinChange(BaseModel):
    model_config = {"extra": "forbid"}
    current_pin: str = Field(pattern=r"^[0-9]{4}$")
    new_pin: str = Field(pattern=r"^[0-9]{4}$")
    confirm_pin: str = Field(pattern=r"^[0-9]{4}$")


class ServiceTakerCreate(BaseModel):
    etsy_listing_enabled: bool = False
    company_name: str = Field(min_length=1, max_length=200)
    contact_name: str = Field(min_length=1, max_length=200)
    username: str = Field(min_length=1, max_length=100)
    pin: constr(pattern=r"^\d{4}$") = "0000"
    email: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=100)
    billing_address: str | None = Field(default=None, max_length=2000)
    currency: str = Field(default="USD", min_length=3, max_length=3)
    pick_pack_fee: float = Field(default=0, ge=0)
    additional_item_fee: float = Field(default=0, ge=0)
    label_fee: float = Field(default=0, ge=0)
    fulfillment_enabled: bool = True
    manufacturing_enabled: bool = True
    notes: str | None = Field(default=None, max_length=4000)


class ServiceTakerUpdate(BaseModel):
    etsy_listing_enabled: bool | None = None
    company_name: str | None = Field(default=None, min_length=1, max_length=200)
    contact_name: str | None = Field(default=None, min_length=1, max_length=200)
    username: str | None = Field(default=None, min_length=1, max_length=100)
    pin: constr(pattern=r"^\d{4}$") | None = None
    email: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=100)
    billing_address: str | None = Field(default=None, max_length=2000)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    pick_pack_fee: float | None = Field(default=None, ge=0)
    additional_item_fee: float | None = Field(default=None, ge=0)
    label_fee: float | None = Field(default=None, ge=0)
    fulfillment_enabled: bool | None = None
    manufacturing_enabled: bool | None = None
    notes: str | None = Field(default=None, max_length=4000)
    is_active: bool | None = None


class ServiceTakerProductCreate(BaseModel):
    service_taker_id: int | None = Field(default=None, ge=1)
    sku: str | None = Field(default=None, max_length=120)
    name: str = Field(min_length=1, max_length=240)
    barcode: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=4000)
    unit_weight_kg: float | None = Field(default=None, ge=0)
    length_cm: float | None = Field(default=None, ge=0)
    width_cm: float | None = Field(default=None, ge=0)
    height_cm: float | None = Field(default=None, ge=0)
    storage_location: str | None = Field(default=None, max_length=120)


class ServiceTakerProductUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=240)
    barcode: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=4000)
    unit_weight_kg: float | None = Field(default=None, ge=0)
    length_cm: float | None = Field(default=None, ge=0)
    width_cm: float | None = Field(default=None, ge=0)
    height_cm: float | None = Field(default=None, ge=0)
    storage_location: str | None = Field(default=None, max_length=120)
    is_active: bool | None = None


class ServiceTakerInboundItemCreate(BaseModel):
    product_id: int = Field(ge=1)
    quantity: int = Field(ge=1)


class ServiceTakerInboundCreate(BaseModel):
    service_taker_id: int | None = Field(default=None, ge=1)
    client_reference: str | None = Field(default=None, max_length=160)
    carrier: str | None = Field(default=None, max_length=160)
    tracking_number: str | None = Field(default=None, max_length=200)
    expected_at: datetime | None = None
    notes: str | None = Field(default=None, max_length=4000)
    items: list[ServiceTakerInboundItemCreate] = Field(min_length=1, max_length=200)


class ServiceTakerInboundReceiveItem(BaseModel):
    product_id: int = Field(ge=1)
    quantity: int = Field(ge=0)


class ServiceTakerInboundReceive(BaseModel):
    items: list[ServiceTakerInboundReceiveItem] = Field(default_factory=list)
    notes: str | None = Field(default=None, max_length=4000)


class ServiceTakerOrderItemCreate(BaseModel):
    product_id: int = Field(ge=1)
    quantity: int = Field(ge=1)


class ServiceTakerOrderCreate(BaseModel):
    service_taker_id: int | None = Field(default=None, ge=1)
    client_reference: str | None = Field(default=None, max_length=160)
    shipping_request_type: str = Field(default="stock", pattern="^(stock|manufactured|external)$")
    manufacturing_order_id: int | None = Field(default=None, ge=1)
    product_description: str | None = Field(default=None, max_length=4000)
    package_quantity: int = Field(default=1, ge=1, le=100000)
    package_weight_kg: float | None = Field(default=None, ge=0)
    package_length_cm: float | None = Field(default=None, ge=0)
    package_width_cm: float | None = Field(default=None, ge=0)
    package_height_cm: float | None = Field(default=None, ge=0)
    preferred_courier: str | None = Field(default=None, max_length=80)
    shipping_service: str | None = Field(default=None, max_length=160)
    recipient_name: str = Field(min_length=1, max_length=200)
    recipient_company: str | None = Field(default=None, max_length=200)
    recipient_phone: str | None = Field(default=None, max_length=100)
    recipient_email: str | None = Field(default=None, max_length=200)
    address_line_1: str = Field(min_length=1, max_length=300)
    address_line_2: str | None = Field(default=None, max_length=300)
    city: str = Field(min_length=1, max_length=160)
    state: str = Field(min_length=1, max_length=160)
    postal_code: str = Field(min_length=1, max_length=40)
    country: str = Field(default="USA", min_length=2, max_length=100)
    label_source: str = Field(default="Hisbenew", pattern="^(Client|Hisbenew)$")
    notes: str | None = Field(default=None, max_length=4000)
    items: list[ServiceTakerOrderItemCreate] = Field(default_factory=list, max_length=200)


class ServiceTakerOrderAdminUpdate(BaseModel):
    status: str | None = Field(
        default=None,
        pattern="^(Submitted|Awaiting label|Processing|Ready|Shipped|Cancelled)$",
    )
    courier: str | None = Field(default=None, max_length=160)
    shipping_service: str | None = Field(default=None, max_length=160)
    tracking_number: str | None = Field(default=None, max_length=200)
    shipping_cost: float | None = Field(default=None, ge=0)
    pick_pack_cost: float | None = Field(default=None, ge=0)
    label_cost: float | None = Field(default=None, ge=0)
    other_cost: float | None = Field(default=None, ge=0)
    notes: str | None = Field(default=None, max_length=4000)


class ServiceTakerManufacturingRequestCreate(BaseModel):
    service_taker_id: int | None = Field(default=None, ge=1)
    product_id: int | None = Field(default=None, ge=1)
    client_reference: str | None = Field(default=None, max_length=160)
    product_name: str | None = Field(default=None, max_length=240)
    quantity: int = Field(default=1, ge=1, le=100000)
    shipping_requested: bool = False
    shipping_recipient_name: str | None = Field(default=None, max_length=200)
    shipping_address: str | None = Field(default=None, max_length=2000)
    steel_type: str | None = Field(default=None, max_length=120)
    tang_type: str | None = Field(default=None, max_length=80)
    blade_thickness_mm: float | None = Field(default=None, ge=0)
    blade_length_in: float | None = Field(default=None, ge=0)
    overall_length_in: float | None = Field(default=None, ge=0)
    handle_material: str | None = Field(default=None, max_length=160)
    sheath_type: str | None = Field(default=None, max_length=160)
    finish: str | None = Field(default=None, max_length=160)
    hardness: str | None = Field(default=None, max_length=80)
    edge_type: str | None = Field(default=None, max_length=120)
    packaging: str | None = Field(default=None, max_length=160)
    target_unit_price: float | None = Field(default=None, ge=0)
    requested_ready_at: datetime | None = None
    notes: str | None = Field(default=None, max_length=6000)


class ServiceTakerManufacturingShippingRequest(BaseModel):
    recipient_name: str = Field(min_length=1, max_length=200)
    shipping_address: str = Field(min_length=1, max_length=2000)


class ServiceTakerShippingRequestCreate(BaseModel):
    recipient_name: str = Field(min_length=1, max_length=200)
    shipping_address: str = Field(min_length=1, max_length=2000)
    item_description: str = Field(min_length=1, max_length=2000)
    quantity: int = Field(default=1, ge=1, le=100000)
    notes: str | None = Field(default=None, max_length=4000)


class ServiceTakerShippingRequestAdminUpdate(BaseModel):
    status: str | None = Field(default=None, pattern="^(Submitted|Processing|Shipped|Delivered|Cancelled)$")
    shipping_weight_kg: float | None = Field(default=None, ge=0)
    shipping_cost: float | None = Field(default=None, ge=0)
    courier: str | None = Field(default=None, max_length=160)
    tracking_number: str | None = Field(default=None, max_length=200)
    shipping_service: str | None = Field(default=None, max_length=100)
    internal_note: str | None = Field(default=None, max_length=4000)


class ServiceTakerShippingRequestAdminCreate(
    ServiceTakerShippingRequestCreate, ServiceTakerShippingRequestAdminUpdate
):
    service_taker_id: int = Field(ge=1)


class ServiceTakerManufacturingShippingAdminUpdate(BaseModel):
    send_tracking_email: bool = False
    status: str | None = Field(default=None, pattern="^(Submitted|Processing|Shipped|Delivered|Cancelled)$")
    shipping_weight_kg: float | None = Field(default=None, ge=0)
    shipping_cost: float | None = Field(default=None, ge=0)
    courier: str | None = Field(default=None, max_length=160)
    tracking_number: str | None = Field(default=None, max_length=200)
    shipping_service: str | None = Field(default=None, max_length=100)
    internal_note: str | None = Field(default=None, max_length=4000)


class ServiceTakerManufacturingAdminUpdate(BaseModel):
    quantity: int = Field(default=1, ge=1, le=100000)
    send_tracking_email: bool = False
    status: str | None = Field(
        default=None,
        pattern="^(Quote requested|Quoted|Rejected|Deposit pending|Confirmed|In production|Quality check|Ready|Completed|Cancelled)$",
    )
    client_reference: str | None = Field(default=None, max_length=160)
    steel_type: str | None = Field(default=None, max_length=120)
    tang_type: str | None = Field(default=None, max_length=80)
    blade_thickness_mm: float | None = Field(default=None, ge=0)
    blade_length_in: float | None = Field(default=None, ge=0)
    overall_length_in: float | None = Field(default=None, ge=0)
    handle_material: str | None = Field(default=None, max_length=160)
    sheath_type: str | None = Field(default=None, max_length=160)
    finish: str | None = Field(default=None, max_length=160)
    hardness: str | None = Field(default=None, max_length=80)
    edge_type: str | None = Field(default=None, max_length=120)
    packaging: str | None = Field(default=None, max_length=160)
    quoted_unit_price: float | None = Field(default=None, ge=0)
    other_cost: float | None = Field(default=None, ge=0)
    other_cost_label: str | None = Field(default=None, max_length=120)
    deposit_required: float | None = Field(default=None, ge=0)
    courier: str | None = Field(default=None, max_length=160)
    tracking_number: str | None = Field(default=None, max_length=200)
    shipping_weight_kg: float | None = Field(default=None, ge=0)
    shipping_cost: float | None = Field(default=None, ge=0)
    estimated_ready_at: datetime | None = None
    admin_notes: str | None = Field(default=None, max_length=6000)
    update_message: str | None = Field(default=None, max_length=4000)


class ServiceTakerManufacturingPaymentCreate(BaseModel):
    amount: float = Field(gt=0)
    payment_type: str = Field(default="Payment", max_length=80)
    method: str | None = Field(default=None, max_length=120)
    reference: str | None = Field(default=None, max_length=160)
    note: str | None = Field(default=None, max_length=2000)
    paid_at: datetime | None = None

