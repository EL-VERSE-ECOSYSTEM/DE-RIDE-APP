package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"math"
	"os"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5/pgxpool"
)

type hardwareGPSEvent struct {
	IMEI      string    `json:"imei"`
	Timestamp time.Time `json:"timestamp"`
	Latitude  *float64  `json:"lat"`
	Longitude *float64  `json:"lng"`
	Speed     *float64  `json:"speed"`
	Source    string    `json:"source"`
}

func registerHardwareGPSWebhook(v1 fiber.Router, db *pgxpool.Pool, publish func(string, fiber.Map)) {
	v1.Post("/gps/hardware/webhook", func(c *fiber.Ctx) error {
		body := c.Body()
		if len(body) == 0 || len(body) > 2048 {
			return c.Status(413).JSON(errJSON("ERR_GPS_EVENT_SIZE_INVALID"))
		}
		secret := strings.TrimSpace(os.Getenv("HARDWARE_GPS_WEBHOOK_SECRET"))
		if len(secret) < 32 {
			return c.Status(503).JSON(errJSON("ERR_GPS_WEBHOOK_NOT_CONFIGURED"))
		}
		if !validHardwareGPSSignature(body, c.Get("X-GPS-Signature"), secret) {
			return c.Status(401).JSON(errJSON("ERR_GPS_SIGNATURE_INVALID"))
		}
		var event hardwareGPSEvent
		if err := c.BodyParser(&event); err != nil {
			return c.Status(400).JSON(errJSON("ERR_GPS_EVENT_INVALID"))
		}
		event.IMEI = strings.TrimSpace(event.IMEI)
		event.Source = strings.ToUpper(strings.TrimSpace(event.Source))
		now := time.Now().UTC()
		if !validHardwareGPSIMEI(event.IMEI) || event.Source != "HARDWARE" || !hardwareGPSTimestampIsFresh(event.Timestamp, now) {
			return c.Status(422).JSON(errJSON("ERR_GPS_EVENT_INVALID"))
		}
		if event.Latitude == nil || event.Longitude == nil || event.Speed == nil || !validGPSCoordinates(*event.Latitude, *event.Longitude, *event.Speed) {
			return c.Status(422).JSON(errJSON("ERR_GPS_COORDINATES_INVALID"))
		}

		rows, err := db.Query(c.UserContext(), `SELECT t.id FROM trips t JOIN vehicle_registrations v ON v.id=t.vehicle_registration_id JOIN users u ON u.id=t.driver_id WHERE v.hardware_gps_imei=$1 AND v.verification_status='APPROVED' AND u.gps_opt_in=true AND t.status IN ('OPEN','BOARDING','DEPARTED','IN_TRANSIT') ORDER BY t.departure_at DESC LIMIT 2`, event.IMEI)
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_GPS_TRIP_LOOKUP_FAILED"))
		}
		defer rows.Close()
		var tripIDs []string
		for rows.Next() {
			var tripID string
			if err = rows.Scan(&tripID); err != nil {
				return c.Status(500).JSON(errJSON("ERR_DATABASE_QUERY"))
			}
			tripIDs = append(tripIDs, tripID)
		}
		if err = rows.Err(); err != nil {
			return c.Status(500).JSON(errJSON("ERR_DATABASE_QUERY"))
		}
		if len(tripIDs) == 0 {
			return c.Status(404).JSON(errJSON("ERR_GPS_DEVICE_TRIP_NOT_FOUND"))
		}
		if len(tripIDs) != 1 {
			return c.Status(409).JSON(errJSON("ERR_GPS_DEVICE_TRIP_AMBIGUOUS"))
		}
		tripID := tripIDs[0]
		tag, err := db.Exec(c.UserContext(), `UPDATE trips t SET current_location=ST_SetSRID(ST_MakePoint($1,$2),4326)::geography,gps_source='HARDWARE',gps_updated_at=$3 FROM vehicle_registrations v,users u WHERE t.id=$4 AND t.vehicle_registration_id=v.id AND v.hardware_gps_imei=$5 AND v.verification_status='APPROVED' AND u.id=t.driver_id AND u.gps_opt_in=true AND t.status IN ('OPEN','BOARDING','DEPARTED','IN_TRANSIT') AND (t.gps_source<>'HARDWARE' OR COALESCE(t.gps_updated_at,'-infinity'::timestamptz)<$3)`, *event.Longitude, *event.Latitude, event.Timestamp.UTC(), tripID, event.IMEI)
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_GPS_UPDATE_FAILED"))
		}
		if tag.RowsAffected() == 0 {
			return c.Status(409).JSON(errJSON("ERR_GPS_EVENT_STALE_OR_TRIP_INACTIVE"))
		}
		update := fiber.Map{"event": "gps:telemetry", "trip_id": tripID, "lat": *event.Latitude, "lng": *event.Longitude, "speed": *event.Speed, "source": "HARDWARE", "updated_at": event.Timestamp.UTC()}
		publish(tripID, update)
		return c.JSON(fiber.Map{"trip_id": tripID, "gps_source": "HARDWARE", "gps_updated_at": event.Timestamp.UTC()})
	})
}

func validHardwareGPSSignature(body []byte, signature, secret string) bool {
	signature = strings.TrimPrefix(strings.TrimSpace(signature), "sha256=")
	provided, err := hex.DecodeString(signature)
	if err != nil || len(provided) != sha256.Size {
		return false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	_, _ = mac.Write(body)
	return hmac.Equal(mac.Sum(nil), provided)
}

func validHardwareGPSIMEI(imei string) bool {
	if len(imei) < 14 || len(imei) > 20 {
		return false
	}
	for _, digit := range imei {
		if digit < '0' || digit > '9' {
			return false
		}
	}
	return true
}

func hardwareGPSTimestampIsFresh(timestamp, now time.Time) bool {
	age := now.Sub(timestamp)
	return !timestamp.IsZero() && age >= -30*time.Second && age <= 5*time.Minute
}

func validGPSCoordinates(lat, lng, speed float64) bool {
	return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && speed >= 0 && speed <= 180 && !math.IsNaN(lat) && !math.IsNaN(lng) && !math.IsInf(lat, 0) && !math.IsInf(lng, 0) && !math.IsNaN(speed) && !math.IsInf(speed, 0)
}

func registerGPSTelemetryRoutes(secure fiber.Router, db *pgxpool.Pool) {
	secure.Get("/admin/live-trips", func(c *fiber.Ctx) error {
		me := c.Locals("identity").(identity)
		if me.Role != "ADMIN" {
			return c.Status(403).JSON(errJSON("ERR_ROLE_FORBIDDEN"))
		}
		rows, err := db.Query(c.UserContext(), `SELECT t.id,t.status,t.gps_source,t.gps_updated_at,ST_Y(t.current_location::geometry),ST_X(t.current_location::geometry),p.name,t.departure_at FROM trips t JOIN bus_parks p ON p.id=t.park_id WHERE t.status IN ('OPEN','BOARDING','DEPARTED','IN_TRANSIT') ORDER BY t.gps_updated_at DESC NULLS LAST LIMIT 500`)
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_LIVE_TRIPS_UNAVAILABLE"))
		}
		defer rows.Close()
		items := make([]fiber.Map, 0)
		for rows.Next() {
			var id, status, source, park string
			var updated, departure *time.Time
			var lat, lng *float64
			if rows.Scan(&id, &status, &source, &updated, &lat, &lng, &park, &departure) != nil {
				return c.Status(500).JSON(errJSON("ERR_DATABASE_QUERY"))
			}
			items = append(items, fiber.Map{"trip_id": id, "status": status, "gps_source": source, "gps_updated_at": updated, "latitude": lat, "longitude": lng, "park_name": park, "departure_at": departure})
		}
		return c.JSON(fiber.Map{"trips": items})
	})
}

func storeUserTelemetry(ctx context.Context, db *pgxpool.Pool, user identity, tripID string, lat, lng, speed float64, source string) error {
	source = strings.ToUpper(strings.TrimSpace(source))
	if source != "DRIVER_APP" && source != "DISPATCHER_APP" {
		return errGPSSource
	}
	if !validGPSCoordinates(lat, lng, speed) {
		return errGPSCoordinates
	}
	var allowed bool
	var optedIn bool
	err := db.QueryRow(ctx, `SELECT u.gps_opt_in,EXISTS(SELECT 1 FROM trips t WHERE t.id=$1 AND ((t.driver_id=$2 AND $3='DRIVER_APP') OR ($3='DISPATCHER_APP' AND EXISTS(SELECT 1 FROM trip_operator_assignments a WHERE a.trip_id=t.id AND a.user_id=$2) AND t.status IN ('OPEN','BOARDING')))) FROM users u WHERE u.id=$2`, tripID, user.UserID, source).Scan(&optedIn, &allowed)
	if err != nil || !allowed {
		return errGPSAccess
	}
	if !optedIn {
		return errGPSOptIn
	}
	if source == "DISPATCHER_APP" {
		var within bool
		if err = db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM trips t JOIN bus_parks p ON p.id=t.park_id WHERE t.id=$1 AND p.boundary IS NOT NULL AND ST_Covers(p.boundary,ST_SetSRID(ST_MakePoint($3,$2),4326)::geography) AND ST_Distance(p.location,ST_SetSRID(ST_MakePoint($3,$2),4326)::geography)<=2000)`, tripID, lat, lng).Scan(&within); err != nil || !within {
			return errGPSGeofence
		}
	}
	_, err = db.Exec(ctx, `UPDATE trips SET current_location=ST_SetSRID(ST_MakePoint($1,$2),4326)::geography,gps_source=$3,gps_updated_at=now() WHERE id=$4 AND CASE gps_source WHEN 'HARDWARE' THEN 3 WHEN 'DRIVER_APP' THEN 2 WHEN 'DISPATCHER_APP' THEN 1 ELSE 0 END <= CASE $3 WHEN 'HARDWARE' THEN 3 WHEN 'DRIVER_APP' THEN 2 WHEN 'DISPATCHER_APP' THEN 1 ELSE 0 END`, lng, lat, source, tripID)
	return err
}

type gpsError string

func (e gpsError) Error() string { return string(e) }

const (
	errGPSSource      gpsError = "ERR_GPS_SOURCE_INVALID"
	errGPSCoordinates gpsError = "ERR_GPS_COORDINATES_INVALID"
	errGPSAccess      gpsError = "ERR_GPS_TRIP_ACCESS_DENIED"
	errGPSOptIn       gpsError = "ERR_GPS_OPT_IN_REQUIRED"
	errGPSGeofence    gpsError = "ERR_GPS_GEOFENCE_REQUIRED"
)
