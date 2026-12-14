<script setup lang="ts">
import {
  Key,
  Lock,
  Refresh,
  TrendCharts,
  User,
} from "@element-plus/icons-vue";
import { ElMessage, type FormInstance, type FormRules } from "element-plus";
import { computed, nextTick, onMounted, reactive, ref } from "vue";
import { useRoute, useRouter } from "vue-router";

import { getCaptcha } from "@/api/auth";
import ThemeSwitch from "@/components/admin/ThemeSwitch.vue";
import BeianFooter from "@/components/BeianFooter.vue";
import { useAuthStore } from "@/stores/auth";
import { usePermissionStore } from "@/stores/permission";
import { useThemeStore } from "@/stores/theme";
import type { CaptchaResponse } from "@/types/api";
import {
  buildLoginRequest,
  normalizeCaptchaImage,
} from "@/utils/captcha";

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();
const permissionStore = usePermissionStore();
const theme = useThemeStore();

const formRef = ref<FormInstance>();
const submitting = ref(false);
const captchaLoading = ref(false);
const captcha = ref<CaptchaResponse | null>(null);
const form = reactive({
  userName: "",
  password: "",
  captchaCode: "",
});

const rules: FormRules = {
  userName: [
    { required: true, message: "请输入用户名", trigger: "blur" },
    { min: 4, max: 32, message: "用户名长度为 4–32 位", trigger: "blur" },
  ],
  password: [
    { required: true, message: "请输入密码", trigger: "blur" },
    { min: 8, max: 64, message: "密码长度为 8–64 位", trigger: "blur" },
  ],
  captchaCode: [
    { required: true, message: "请输入图片验证码", trigger: "blur" },
  ],
};

const captchaImage = computed(() =>
  normalizeCaptchaImage(captcha.value?.captchaImg ?? ""),
);

async function refreshCaptcha(): Promise<void> {
  if (captchaLoading.value) return;
  captchaLoading.value = true;
  form.captchaCode = "";
  try {
    captcha.value = await getCaptcha();
  } catch {
    captcha.value = null;
  } finally {
    captchaLoading.value = false;
  }
}

async function handleSubmit(): Promise<void> {
  if (submitting.value || captchaLoading.value) return;
  submitting.value = true;
  try {
    const valid = await formRef.value?.validate().catch(() => false);
    if (!valid) {
      await nextTick();
      formRef.value?.$el.querySelector(".is-error input")?.focus();
      return;
    }
    if (!captcha.value || !captchaImage.value) {
      ElMessage.warning("验证码尚未加载，请刷新后重试");
      await refreshCaptcha();
      return;
    }
    await authStore.authenticate(
      buildLoginRequest(
        form.userName,
        form.password,
        form.captchaCode,
        captcha.value,
      ),
    );
    await permissionStore.initialize(router);
    const redirect =
      typeof route.query.redirect === "string" &&
      route.query.redirect.startsWith("/") &&
      route.query.redirect !== "/login"
        ? route.query.redirect
        : permissionStore.firstPath;
    ElMessage.success("登录成功");
    if (redirect === "/risk-dashboard/" || redirect.startsWith("/risk-dashboard/?") || redirect.startsWith("/risk-dashboard/#")) {
      window.location.assign(redirect);
    } else {
      await router.replace(redirect);
    }
  } catch {
    await refreshCaptcha();
  } finally {
    submitting.value = false;
  }
}

onMounted(refreshCaptcha);
</script>

<template>
  <div class="login-shell">
    <header class="login-tools">
      <ThemeSwitch>外观设置</ThemeSwitch>
    </header>
    <main class="login-page">
      <section class="login-card" aria-labelledby="login-heading">
        <header class="login-heading">
          <div class="login-brand">
            <span class="login-brand__mark"><TrendCharts aria-hidden="true" /></span>
            Vita Stock
          </div>
          <h1 id="login-heading">管理端登录</h1>
        </header>

        <el-form
          ref="formRef"
          :model="form"
          :rules="rules"
          label-position="top"
          size="large"
          @submit.prevent="handleSubmit"
        >
          <el-form-item label="用户名" prop="userName">
            <el-input
              v-model.trim="form.userName"
              :prefix-icon="User"
              name="username"
              autocomplete="username"
              maxlength="32"
              placeholder="请输入用户名"
            />
          </el-form-item>
          <el-form-item label="密码" prop="password">
            <el-input
              v-model="form.password"
              :prefix-icon="Lock"
              name="password"
              type="password"
              show-password
              autocomplete="current-password"
              maxlength="64"
              placeholder="请输入密码"
            />
          </el-form-item>
          <el-form-item label="图形验证码" prop="captchaCode" for="captcha-code">
            <div class="captcha-field">
              <el-input
                id="captcha-code"
                v-model.trim="form.captchaCode"
                :prefix-icon="Key"
                maxlength="8"
                autocomplete="off"
                placeholder="输入图片字符"
              />
              <button
                class="captcha-image"
                type="button"
                :aria-label="captchaImage ? '刷新图形验证码' : '重新加载图形验证码'"
                :disabled="captchaLoading || submitting"
                @click="refreshCaptcha"
              >
                <img
                  v-if="captchaImage && !captchaLoading"
                  :src="captchaImage"
                  alt="图形验证码，点击刷新"
                  @error="captcha = null"
                />
                <template v-else>
                  <el-icon :class="{ 'is-loading': captchaLoading }"><Refresh /></el-icon>
                  {{ captchaLoading ? "加载中" : "重新加载" }}
                </template>
              </button>
            </div>
          </el-form-item>
          <el-button
            class="login-submit"
            type="primary"
            native-type="submit"
            :loading="submitting"
            :disabled="captchaLoading"
          >
            {{ submitting ? "正在登录" : "登录" }}
          </el-button>
        </el-form>
        <p class="login-security">登录操作将记录安全日志</p>
      </section>
    </main>
    <BeianFooter :theme="theme.dark ? 'dark' : 'light'" />
  </div>
</template>

<style scoped>
.login-shell {
  display: grid;
  grid-template-rows: auto 1fr auto;
  min-height: 100vh;
  min-height: 100dvh;
  background:
    radial-gradient(ellipse at 15% 0%, color-mix(in srgb, var(--color-primary) 10%, transparent), transparent 52%),
    radial-gradient(ellipse at 90% 95%, color-mix(in srgb, var(--color-primary) 7%, transparent), transparent 46%),
    var(--color-background);
}

.login-tools {
  display: flex;
  justify-content: flex-end;
  padding: 12px clamp(12px, 3vw, 44px);
}

.login-page {
  display: grid;
  place-items: center;
  padding: 16px;
}

.login-card {
  width: min(420px, 100%);
  min-width: 0;
  padding: 36px 36px 28px;
  border: 1px solid var(--color-border);
  border-radius: 16px;
  background: var(--color-surface);
  box-shadow: var(--shadow-card), 0 24px 60px -28px color-mix(in srgb, var(--color-primary) 18%, transparent);
}

.login-heading {
  margin-bottom: 26px;
  text-align: center;
}

.login-brand {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--color-primary);
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.03em;
}

.login-brand__mark {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 10px;
  color: var(--color-on-primary);
  background: var(--color-primary);
  box-shadow: var(--shadow-primary);
}

.login-brand__mark svg {
  width: 23px;
  height: 23px;
}

h1 {
  margin: 14px 0 0;
  font-size: 24px;
  line-height: 1.4;
  letter-spacing: 0.02em;
}

.login-card :deep(.el-form-item) { margin-bottom: 22px; }
.login-card :deep(.el-form-item__label) {
  margin-bottom: 7px;
  color: var(--color-text);
  font-weight: 500;
}

.login-card :deep(.el-input__wrapper) {
  min-height: 44px;
}

.captcha-field {
  width: 100%;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 120px;
  gap: 12px;
}

.captcha-image {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0;
  height: 44px;
  overflow: hidden;
  border: 1px solid var(--color-control-border);
  border-radius: var(--radius-sm);
  color: var(--color-primary);
  background: var(--color-surface-subtle);
  cursor: pointer;
  font-size: 14px;
}

.captcha-image img { width: 100%; height: 100%; object-fit: contain; }
.captcha-image:hover { border-color: var(--color-primary); }
.captcha-image:disabled { cursor: wait; }

.login-submit {
  width: 100%;
  height: 44px;
  margin-top: 4px;
  font-size: 16px;
  font-weight: 600;
}

.login-security {
  margin: 18px 0 0;
  color: var(--color-text-secondary);
  text-align: center;
  font-size: 13px;
}

@media (max-width: 480px) {
  .login-card { padding: 26px 20px 22px; }
  .login-tools { padding-block: 6px; }
  .captcha-field { grid-template-columns: minmax(0, 1fr) 102px; gap: 8px; }
  .login-card :deep(.el-input__inner) { font-size: 16px; }
}
</style>
