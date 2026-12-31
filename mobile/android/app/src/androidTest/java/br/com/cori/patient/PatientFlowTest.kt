package br.com.cori.patient

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.*
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class PatientFlowTest {
    @get:Rule val compose = createComposeRule()

    @Test fun keystoreRoundtripAndRemovalInDisposableInstrumentationApp() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val vault = Vault(context)
        // Do not overwrite a session on a reused device.
        assertNull(vault.read())
        try {
            vault.save("synthetic-session-only")
            assertEquals("synthetic-session-only", Vault(context).read())
        } finally {
            vault.clear()
        }
        assertNull(Vault(context).read())
    }

    @Test fun guideAllowsBackAndSkip() {
        compose.setContent {
            var index by remember { mutableIntStateOf(0) }
            MaterialTheme { if (index in guide.indices) Guide(index) { index = it } }
        }
        compose.onNodeWithText("Avançar").performClick()
        compose.onNodeWithText("Sua próxima consulta").assertIsDisplayed()
        compose.onNodeWithText("Voltar").performClick()
        compose.onNodeWithText("Sou a Cori").assertIsDisplayed()
        compose.onNodeWithText("Pular guia").performClick()
        compose.onNodeWithText("Sou a Cori").assertDoesNotExist()
    }
}
