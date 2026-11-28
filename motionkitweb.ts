/**
 * MotionKit Web – Version 0.0.3
 * Calliope mini V2 / MotionKitV2
 *
 * Direkte I2C-Motorsteuerung
 * Pfeiltasten und Joystick über Bluetooth-UART
 * LEDs vorne und RGB-LEDs unten
 */
//% color="#81C7F5" icon="\uf085" block="MotionKit Web"
namespace motionkitweb {

    export enum Motor {
        //% block="links"
        Links = 0,
        //% block="rechts"
        Rechts = 1,
        //% block="beide"
        Beide = 2
    }

    export enum Richtung {
        //% block="vorwärts"
        Vorwaerts = 0,
        //% block="rückwärts"
        Rueckwaerts = 1
    }

    export enum WebTaste {
        //% block="↑"
        Hoch = 0,
        //% block="↓"
        Runter = 1,
        //% block="←"
        Links = 2,
        //% block="→"
        Rechts = 3
    }

    export enum LED {
        //% block="links"
        Links = 0,
        //% block="rechts"
        Rechts = 1,
        //% block="beide"
        Beide = 2
    }

    export enum Zustand {
        //% block="AN"
        An = 1,
        //% block="AUS"
        Aus = 0
    }

    let webGestartet = false
    let letzteNachricht = 0
    let motorenAktiv = false
    let aktuelleTaste = -1
    let joystickAktiv = false
    let ereignisse: number[] = []
    let funktionen: (() => void)[] = []

    let fahrzeit = 150
    let drehzeit = 75
    let totzone = 10
    let joystickTimeout = 250

    // Direkte I2C-Motorsteuerung

    function einzelmotor(
        motor: Motor,
        richtung: Richtung,
        tempo: number
    ): void {

        tempo = Math.constrain(Math.round(tempo), 0, 255)

        let daten = pins.createBuffer(3)

        daten[0] = motor == Motor.Links ? 0x00 : 0x02
        daten[1] = tempo == 0 ? 0 : richtung
        daten[2] = tempo

        pins.i2cWriteBuffer(0x10, daten)
    }

    function stoppen(): void {

        einzelmotor(Motor.Links, Richtung.Vorwaerts, 0)
        einzelmotor(Motor.Rechts, Richtung.Vorwaerts, 0)

        motorenAktiv = false
    }

    /**
     * MotionKit-Motor steuern (Tempo 0–255).
     */
    //% blockId=motionkitweb_motor
    //% block="Motor %motor Richtung %richtung Tempo %tempo"
    //% tempo.shadow=math_number_minmax
    //% tempo.min=0 tempo.max=255 tempo.defl=200
    //% weight=100
    export function motor(
        motor: Motor,
        richtung: Richtung,
        tempo: number
    ): void {

        if (motor == Motor.Links || motor == Motor.Beide) {
            einzelmotor(Motor.Links, richtung, tempo)
        }

        if (motor == Motor.Rechts || motor == Motor.Beide) {
            einzelmotor(Motor.Rechts, richtung, tempo)
        }

        if (tempo > 0) {

            motorenAktiv = true
            letzteNachricht = input.runningTime()

        } else if (motor == Motor.Beide) {

            motorenAktiv = false
        }
    }

    // LED-Steuerung über I2C

    function ledRegister(
        register: number,
        wert: number
    ): void {

        let daten = pins.createBuffer(2)

        daten[0] = register
        daten[1] = wert

        pins.i2cWriteBuffer(0x10, daten)
    }

    /**
     * Die vorderen LEDs des MotionKit
     * ein- und ausschalten.
     */
    //% blockId=motionkitweb_led
    //% block="LEDs vorne %led %zustand"
    //% weight=60
    export function led(
        led: LED,
        zustand: Zustand
    ): void {

        if (led == LED.Links || led == LED.Beide) {
            ledRegister(0x0B, zustand)
        }

        if (led == LED.Rechts || led == LED.Beide) {
            ledRegister(0x0C, zustand)
        }
    }

    /**
     * Farbe der RGB-LEDs auf der
     * Unterseite des MotionKit einstellen.
     */
    //% blockId=motionkitweb_rgb
    //% block="RGB-LEDs unten %farbe"
    //% farbe.shadow="colorNumberPicker"
    //% weight=50
    export function rgbLed(farbe: number): void {

        ledRegister(0x18, (farbe >> 16) & 255)
        ledRegister(0x19, (farbe >> 8) & 255)
        ledRegister(0x1A, farbe & 255)
    }

    // Automatische Joysticksteuerung

    function joystickMotoren(x: number, y: number): void {

        x = Math.constrain(x, -100, 100)
        y = Math.constrain(y, -100, 100)

        if (Math.abs(x) <= totzone) x = 0
        if (Math.abs(y) <= totzone) y = 0

        if (x == 0 && y == 0) {
            stoppen()
            return
        }

        let links = y + x
        let rechts = y - x

        let maximum = Math.max(
            100,
            Math.max(Math.abs(links), Math.abs(rechts))
        )

        links = links * 100 / maximum
        rechts = rechts * 100 / maximum

        let tempoLinks = Math.round(Math.abs(links) * 255 / 100)
        let tempoRechts = Math.round(Math.abs(rechts) * 255 / 100)

        einzelmotor(
            Motor.Links,
            links >= 0 ? Richtung.Vorwaerts : Richtung.Rueckwaerts,
            tempoLinks
        )

        einzelmotor(
            Motor.Rechts,
            rechts >= 0 ? Richtung.Vorwaerts : Richtung.Rueckwaerts,
            tempoRechts
        )

        motorenAktiv = true
    }

    function joystickAuswerten(text: string): boolean {

        while (text.length > 0 && text.charAt(0) == "X") {
            text = text.substr(1)
        }

        let komma = text.indexOf(",Y")

        if (komma < 0) return false

        let xText = text.substr(0, komma)
        let yText = text.substr(komma + 2)

        if (xText.length < 2 || yText.length < 2) return false

        if (
            (xText.charAt(0) != "+" && xText.charAt(0) != "-") ||
            (yText.charAt(0) != "+" && yText.charAt(0) != "-")
        ) {
            return false
        }

        let x = parseFloat(xText)
        let y = parseFloat(yText)

        if (isNaN(x) || isNaN(y)) return false

        joystickAktiv = true
        aktuelleTaste = -1
        letzteNachricht = input.runningTime()

        joystickMotoren(x, y)

        return true
    }

    /**
     * Web-Bluetooth UART starten.
     */
    //% blockId=motionkitweb_bluetooth
    //% block="Web-Bluetooth starten"
    //% weight=80
    export function webBluetoothStarten(): void {

        if (webGestartet) return

        webGestartet = true

        stoppen()

        bluetooth.startUartService()

        bluetooth.onBluetoothDisconnected(function () {

            stoppen()
            joystickAktiv = false

        })

        control.inBackground(function () {

            while (true) {

                let befehl = bluetooth.uartReadUntil("\n")

                befehl = befehl.trim()

                if (!joystickAuswerten(befehl)) {

                    let taste = -1

                    if (befehl == "up") {
                        taste = WebTaste.Hoch
                    } else if (befehl == "down") {
                        taste = WebTaste.Runter
                    } else if (befehl == "left") {
                        taste = WebTaste.Links
                    } else if (befehl == "right") {
                        taste = WebTaste.Rechts
                    }

                    if (taste >= 0) {

                        joystickAktiv = false
                        aktuelleTaste = taste
                        letzteNachricht = input.runningTime()

                        for (let i = 0; i < ereignisse.length; i++) {

                            if (ereignisse[i] == taste) {
                                funktionen[i]()
                            }
                        }
                    }
                }

                basic.pause(10)
            }
        })

        // Sicherheitsabschaltung

        control.inBackground(function () {

            while (true) {

                if (motorenAktiv) {

                    let zeit = fahrzeit

                    if (joystickAktiv) {

                        zeit = joystickTimeout

                    } else if (
                        aktuelleTaste == WebTaste.Links ||
                        aktuelleTaste == WebTaste.Rechts
                    ) {

                        zeit = drehzeit
                    }

                    if (
                        input.runningTime() - letzteNachricht >= zeit
                    ) {
                        stoppen()
                    }
                }

                basic.pause(20)
            }
        })
    }

    /**
     * Ereignis für die vier Web-Pfeiltasten.
     */
    //% blockId=motionkitweb_webtaste
    //% block="wenn Web-Taste %taste empfangen"
    //% weight=70
    export function wennWebTaste(
        taste: WebTaste,
        handler: () => void
    ): void {

        ereignisse.push(taste)
        funktionen.push(handler)
    }
}
