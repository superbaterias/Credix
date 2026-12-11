# Colección Postman de Credix SB

## Importar

1. En Postman, selecciona **Import**.
2. Importa `Credix-SB.postman_collection.json` y `Credix-SB-QA.postman_environment.json`.
3. Selecciona el entorno **Credix SB - QA local**.
4. Configura `baseUrl` si la API no está en `http://localhost:3000`.
5. Introduce `posApiKey` en el entorno como valor secreto. No exportes el entorno con esa clave.

La colección contiene cinco endpoints POS autenticados y dos endpoints públicos para el cliente.

## Orden recomendado para probar

1. Ejecuta **POS → Crear solicitud y enviar enlace**. El pre-request genera una referencia QA y un `Idempotency-Key` nuevos en cada ejecución. Guarda automáticamente el UUID devuelto en `paymentRequestId`.
2. Confirma que el correo llegó y copia el token de su enlace a la variable secreta `paymentToken`. La API no expone el token en la respuesta POS.
3. Ejecuta **Cliente → Cargar solicitud para mostrar en la página** para comprobar token, monto, moneda y cuotas disponibles.
4. Solo en QA, ejecuta **Cliente → Enviar tarjeta para cobrar** con la tarjeta de prueba acordada y una cuota permitida.
5. Ejecuta **POS → Consultar solicitud y trazabilidad**. Verifica el estado, los intentos y los eventos.
6. Para una solicitud pendiente, puedes probar **Reenviar enlace** o **Cancelar solicitud**. Para una aprobada, prueba **Reversar pago aprobado** únicamente según el procedimiento acordado con Credix.

## Datos y reglas del contrato

### Crear solicitud

```json
{
  "externalReference": "QA-REFERENCIA-UNICA",
  "amountMinor": 20000,
  "currency": "188",
  "customerEmail": "cliente.qa@example.com",
  "cashUser": "CAJA-01"
}
```

- `externalReference`: texto único de hasta 25 caracteres.
- `amountMinor`: entero positivo en centavos/unidad menor; `20000` representa ₡200,00.
- `currency`: `188` CRC o `840` USD.
- `customerEmail`: correo válido de destino.
- `cashUser`: identificador de caja/usuario, hasta 64 caracteres.
- `Idempotency-Key`: de 8 a 128 caracteres seguros. Use una clave nueva para una operación nueva y reutilice la misma al reintentar exactamente la misma creación después de un timeout.

### Cobrar

```json
{
  "cardNumber": "4417650012147303",
  "expiration": "03/2029",
  "cvv": "000",
  "quota": 1
}
```

El ejemplo es solo para QA. El backend valida tarjeta/cuotas y obtiene el monto y moneda de la solicitud guardada. No almacena PAN/CVV. No envíe datos reales por Postman.

## Seguridad y operación

- `POS_API_KEY` autentica exclusivamente endpoints del POS. Manténgala en una variable secreta, nunca en código frontend, repositorio o aplicación cliente distribuida.
- El enlace de pago contiene un token secreto. Trátelo como una credencial y no lo comparta públicamente.
- No guarde ni registre PAN, CVV, PIN ni track. Tenga cuidado con el historial de requests y las capturas de Postman.
- `REVIEW` o timeout representa resultado incierto. No repita el cargo ni el reverso a ciegas; consulte la trazabilidad y siga el proceso operativo con Credix.
- En producción, use HTTPS y un entorno separado. Cambie `baseUrl`; no reutilice variables/credenciales de QA.

## Errores comunes

- `401 Unauthorized`: API key ausente/incorrecta.
- `400 Bad Request`: DTO inválido, campos faltantes o adicionales.
- `404 Not Found`: UUID/token no existe o token inválido.
- `409 Conflict`: estado no permite la acción, solicitud ya procesándose o idempotency key reutilizada con otros datos.
- `410 Gone`: enlace vencido o no disponible.
- `422 Unprocessable Entity`: validación de negocio, como cuotas no permitidas.
- `429 Too Many Requests`: se excedió el límite de intentos.
- `503 Service Unavailable`: configuración del proveedor incompleta o dependencia no disponible.

Los errores concretos pueden variar por validación y configuración; el mensaje JSON de la API es la referencia para cada respuesta.
