# HARDVO — Order se Delivery tak (simple explanation)

Ye document aam bhasha me batata hai ki HARDVO app me **ek order place hone se leke customer ke haath me samaan pahunchne tak** kya-kya hota hai. Koi technical cheez nahi — bas poori kahani, step by step.

---

## Kaun-kaun log is kahani me hain

- **Customer** — jo app pe order karta hai (ya **Partner** — plumber, electrician, contractor jaise log, jinke liye alag pricing hoti hai).
- **HARDVO** — dukaan/warehouse, jahan se samaan nikalta hai.
- **Rider** (delivery wala) — jo samaan uthata hai aur customer tak pahunchata hai.

---

## Poori kahani — step by step

### 1. Customer order karta hai
Customer app kholta hai, products cart me daalta hai, address choose karta hai, aur order place kar deta hai.

Do tareeke se paisa de sakta hai:
- **Cash on Delivery (COD)** — abhi kuch nahi dena, samaan aane pe cash/UPI dena.
- **Online payment** — abhi app me hi pay kar dena.

### 2. Payment settle hoti hai
- **COD** ho to order turant "pakka" ho jaata hai.
- **Online** ho to jaise hi payment successful hoti hai, order "pakka" ho jaata hai. Agar payment fail ho jaaye ya customer beech me chhod de, to thodi der (30 minute) baad order apne aap cancel ho jaata hai aur samaan wapas stock me chala jaata hai — taaki stock block na rahe.

Jaise hi order pakka hota hai, uska saamaan stock me se kam ho jaata hai (taaki do logo ko ek hi cheez na bik jaaye).

### 3. Order HARDVO ke system me aa jaata hai
Ab ye order "delivery ke liye ready" list me aa jaata hai, jahan se rider ise uthayega.

### 4. Rider order accept karta hai
Rider apni delivery app me available orders dekhता hai aur ek order **accept** kar leta hai. Accept karte hi wo order us rider ka ho jaata hai — ab wahi iski delivery karega.

### 5. Rider warehouse se samaan pickup karta hai
Rider warehouse jaata hai, samaan uthata hai, aur **ek photo kheenchta hai** (proof ke liye ki samaan sahi-salamat uthaya). Photo diye bina pickup aage nahi badhta.

> Pehle yahan OTP/zyada formality thi — ab bas **photo** se kaam ho jaata hai, seedha aur fast.

### 6. Customer ko turant notification jaati hai
Jaise hi rider pickup karta hai, customer ke phone pe ek **notification** aa jaati hai:
*"Aapka order pick ho gaya hai, jald hi raaste me hoga."*
Isse customer ko pata rehta hai ki uska order move kar raha hai.

### 7. Rider raaste me nikal padta hai
Rider "**delivery shuru**" karta hai aur customer ke ghar ki taraf nikalta hai. Ab customer app me order ka status **"On the way / Out for delivery"** dikhne lagta hai, aur customer live track kar sakta hai ki uska order kis stage pe hai.

### 8. Customer aur Rider ek-dusre se baat kar sakte hain (free calling)
Pickup ke baad se, customer aur rider dono **app ke andar hi free internet call** kar sakte hain — bina ek-dusre ka phone number dikhe. (Ghar dhoondhne ya "main pahunchने wala hoon" bolne ke liye bahut kaam ka.)

### 9. Rider samaan deliver karta hai
Rider customer ke ghar pahunchta hai, samaan deta hai, aur **delivery ki ek photo** kheenchta hai (proof ki samaan pahuncha). Yahan bhi **OTP ki zaroorat nahi** — bas photo.

### 10. Order complete
- Agar **COD** tha, to rider cash/UPI collect karta hai aur order ko **"Delivered"** mark kar deta hai.
- Agar pehle hi online pay ho chuka tha, to seedha **"Delivered"**.

Bas — order ki yatra yahan khatam. 🎉

---

## Customer ko poore time kya dikhta hai

Customer app me ek simple progress dikhta rehta hai, jaise:

```
Confirmed  →  Preparing  →  On the way  →  Delivered
```

Har step pe status apne aap aage badhता hai jaise-jaise rider kaam karta hai. Pickup ke baad "Call rider" ka option bhi aa jaata hai.

---

## Ek special case — Partner "request" order

Partner (plumber/electrician/contractor waghairah) ko **price nahi dikhti**. Wo bina price dekhe ek **request** bhejta hai (jaise "mujhe ye-ye saaman chahiye"). HARDVO ki team us request pe **price lagati hai aur confirm karti hai** — tab wo ek normal order ban jaata hai aur upar wali wahi delivery kahani follow karta hai.

---

## Short me, ek line me

> Customer order karta hai → payment pakki hoti hai → rider order uthata hai → warehouse se **photo ke saath pickup** → customer ko **notification** → rider raaste me (live track + free call) → ghar pe **photo ke saath delivery** (OTP nahi) → **Delivered**.
