package com.nelja.urqr.billing.catalog.item;
import jakarta.persistence.*; import java.math.BigDecimal; import com.nelja.urqr.billing.catalog.category.MenuCategory;
@Entity @Table(name="menu_item",uniqueConstraints=@UniqueConstraint(name="uk_item_hotel_id",columnNames={"hotel_id","id"}),indexes={@Index(name="ix_item_hotel_available",columnList="hotel_id,available"),@Index(name="ix_item_hotel_category",columnList="hotel_id,category_id")})
public class MenuItem {
 @Id @Column(length=96)
 private String id; @Column(name = "hotel_id", nullable = false, length = 64) private String hotelId;
 @Column(name="category_id",nullable=false,length=96)
 private String categoryId;
 @Column(nullable=false,length=160)
 private String name;
 @Column(nullable=false,precision=12,scale=2)
 private BigDecimal price; @Column(nullable=false)
    private boolean available=true;
 @Column(nullable=false)
 private boolean active=true;
 @Column(name="cgst_rate",nullable=false,precision=5,scale=2) private BigDecimal cgstRate=BigDecimal.ZERO;
 @Column(name="sgst_rate",nullable=false,precision=5,scale=2) private BigDecimal sgstRate=BigDecimal.ZERO;
 @Column(name="vat_rate",nullable=false,precision=5,scale=2) private BigDecimal vatRate=BigDecimal.ZERO;
 @Column(name="discount_percent",nullable=false,precision=5,scale=2) private BigDecimal discountPercent=BigDecimal.ZERO;
 @Column(name="kitchen_station",nullable=false,length=32) private String kitchenStation="ALL";
 @Column(name="image_url",length=2048) private String imageUrl;
 @Column(name="canonical_sku",length=64) private String canonicalSku;
 @Column(name="is_vegetarian",nullable=false) private boolean vegetarian;
 @Column(name="dietary_type",length=16) private String dietaryType;
 @ManyToOne(fetch=FetchType.LAZY) @JoinColumns({@JoinColumn(name="hotel_id",referencedColumnName="hotel_id",insertable=false,updatable=false),@JoinColumn(name="category_id",referencedColumnName="id",insertable=false,updatable=false)}) private MenuCategory category;
 protected MenuItem(){} public MenuItem(String id,String h,String c,String n,BigDecimal p){this.id=id;hotelId=h;categoryId=c;update(c,n,p);}
 public String getId(){return id;} public String getHotelId(){return hotelId;} public String getCategoryId(){return categoryId;} public String getCategoryName(){return category==null?null:category.getName();} public String getName(){return name;} public BigDecimal getPrice(){return price;} public boolean isAvailable(){return available&&active;}
 public BigDecimal getCgstRate(){return cgstRate;} public BigDecimal getSgstRate(){return sgstRate;} public BigDecimal getVatRate(){return vatRate;} public BigDecimal getDiscountPercent(){return discountPercent;}
 public String getKitchenStation(){return kitchenStation;}
 public String getImageUrl(){return imageUrl;}
 public String getCanonicalSku(){return canonicalSku;}
 public void setCanonicalSku(String value){
  if(value==null||value.isBlank()){canonicalSku=null;return;}
  String normalized=value.trim().toUpperCase(java.util.Locale.ROOT);
  if(normalized.length()>64||!normalized.matches("[A-Z0-9][A-Z0-9._-]{0,63}"))throw new IllegalArgumentException("Canonical SKU must use letters, numbers, dots, underscores, or hyphens");
  canonicalSku=normalized;
 }
 public void setImageUrl(String value){
  if(value==null){imageUrl=null;return;}
  String normalized=value.trim();
  if(normalized.isEmpty()){imageUrl=null;return;}
  if(normalized.length()>2048||normalized.chars().anyMatch(Character::isISOControl))throw new IllegalArgumentException("Image URL is invalid");
  try{
   java.net.URI uri=java.net.URI.create(normalized);
   if(uri.isAbsolute()&&(!java.util.Set.of("http","https").contains(uri.getScheme().toLowerCase(java.util.Locale.ROOT))||uri.getHost()==null))throw new IllegalArgumentException("Image URL must use HTTP or HTTPS");
   if(!uri.isAbsolute()&&normalized.contains(":"))throw new IllegalArgumentException("Image URL path is invalid");
  }catch(IllegalArgumentException invalid){throw new IllegalArgumentException("Image URL is invalid",invalid);}
  imageUrl=normalized;
 }
 public boolean isVegetarian(){return vegetarian;}
 public void setVegetarian(boolean vegetarian){this.vegetarian=vegetarian;}
 public String getDietaryType(){return dietaryType==null||dietaryType.isBlank()?null:dietaryType;}
 public void setDietaryType(String dietaryType){
  if(dietaryType==null||dietaryType.isBlank()){this.dietaryType="ALL";return;}
  String normalized=dietaryType.trim().toUpperCase(java.util.Locale.ROOT).replace('-','_');
  if(!java.util.Set.of("ALL","VEG","NON_VEG").contains(normalized))throw new IllegalArgumentException("Unsupported dietary type");
  this.dietaryType=normalized;
 }
 public void setKitchenStation(String station){
  String normalized=station==null||station.isBlank()?"ALL":com.nelja.urqr.common.access.HotelKitchenStationService.normalizeCode(station);
  if(!com.nelja.urqr.common.access.HotelKitchenStationService.STATION_CODE_PATTERN.matcher(normalized).matches())throw new IllegalArgumentException("Unsupported kitchen station");
  kitchenStation=normalized;
 }
 public void update(String c,String n,BigDecimal p){update(c,n,p,cgstRate,sgstRate,vatRate,discountPercent);}
 public void update(String c,String n,BigDecimal p,BigDecimal cgst,BigDecimal sgst,BigDecimal vat,BigDecimal discount){if(n==null||n.isBlank()||n.length()>160)throw new IllegalArgumentException("Item name is required");if(p==null||p.signum()<=0||p.scale()>2||p.precision()>12)throw new IllegalArgumentException("Price must be positive with at most two decimal places");categoryId=c;name=n.trim();price=p.setScale(2);cgstRate=rate(cgst,"CGST");sgstRate=rate(sgst,"SGST");vatRate=rate(vat,"VAT");discountPercent=rate(discount,"Discount");}
 private static BigDecimal rate(BigDecimal value,String field){if(value==null)value=BigDecimal.ZERO;if(value.signum()<0||value.compareTo(new BigDecimal("100"))>0||value.scale()>2)throw new IllegalArgumentException(field+" must be between 0 and 100 with at most two decimal places");return value.setScale(2);}
 public void setAvailable(boolean v){available=v;} public void deactivate(){active=false;available=false;}
}
